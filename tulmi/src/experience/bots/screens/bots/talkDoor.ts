/**
 * TALK: THE ONE SCREEN (`bots.talk`, the tab the app opens on). docs/talk-door.md has the whole design.
 *
 * The app used to open on a grid of bots, and a person had to know which one a thing belonged to before they could ask
 * for it. On a phone that grid is a list you scroll. So this is the other way round: one thread, you say what you want,
 * and whichever bot it belongs to answers IN it. Nobody picks a bot to get something done.
 *
 * THE SCREEN DRAWS NOTHING NEW, and that is the design, not a shortcut. Everything in a turn is something the app already
 * draws somewhere:
 *
 *   the words           answerBlocks (screens/bots/parts.ts), as every bot's chat draws them
 *   what the bot drew   showNodes (experience/bots/show.ts): the blocks the bot itself chose from its own answer —
 *                       a choice, the steps, a table, a chart, a drawing (docs/show.md). This is why a "bot interface"
 *                       appears in the chat at all, and why it is only ever as big as the answer needs.
 *   what it found       findsCards (screens/finds.ts): flights, stays, money, weather
 *   a routine to save   routineCard (screens/routines.ts)
 *   what it left to do  jobCard / payCard / waitsCard (screens/shell/doorCards.ts), shared with the Ask screen
 *   Share and Report    answerShare (parts.ts), App Review 1.2 and 4.7.1 — a bot's answer is reportable here too
 *
 * WHAT IS NEW is only the thread's own things: each answer says WHICH bot gave it (a turn's `by`), because one thread holds
 * every bot; and a line where each session began, because the chat is one chat throughout (parts.ts threadBreak).
 *
 * XOBE IS THE ONE DOOR (docs/talk-door.md section 4). There is no picking a bot here: no switcher, no bot's own chat in
 * Talk's place. Every message goes to Xobe, and Xobe routes it to the bot whose workflow it is (bots/door.ts). "/" in the
 * box still names a bot and "@" a person; either way the answer lands in this one thread.
 *
 * CHATS: Talk shows the current chat (the session last touched). The head's balloon opens the card of every chat, to carry
 * an older one on or start a new one (shell/modeHead.ts chatsCard); either way Talk refreshes onto it.
 *
 * XODE ANSWERS HERE TOO. Asking for something in a project in plain language goes to Xode by the same route, and the answer
 * is the job card, which opens the job.
 */
import { getConfig } from "../../../../config.js";
import type { MadeCard } from "../../../../bots/types.js";
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { MENTION_ADD_CAPABILITY, MENTION_COMMANDS_CAPABILITY, MENTION_FIELD_COMPONENT, SITE_VIEW_COMPONENT } from "../../../../../../shared/types/sdui.js";
import type { Card } from "../../../../everyday/index.js";
import type { ChatTurn } from "../../../../botsBots/chat.js";
import { TALK_COMMANDS, slashBots } from "../../../../botsBots/talkWords.js";
import {
  type BotsCtx, page, col, row, text, meta, C, seq, chip, atText,
  emptyState, botLook, botKind, canPersonBot, picture, icon, box,
  mentionField, hasSpaces, botCard, canMove, when, call, canScrollX,
  card, open, SCREENS, primaryButton, labelled,
  keepDraft, canBoxFiles,
canRealtimeCall, canStart, canGlyphMotion, needsSendFace,
} from "../../kit.js";
import { cardSays } from "../../cardSays.js";
import { talkLive } from "../../../../botsBots/talkLive.js";
import { cardBack } from "../firstRun/parts.js";
import { personSearch } from "../spaces/start.js";
import { A as BOTS_API } from "../spaces/parts.js";
import type { BotsDeps } from "../../live.js";
import { askMoment, askMomentInThread, beside, type MomentBot, SENT, SENT_FILES, SENT_ATTACHMENTS, SENT_SHOTS, THREAD_PICTURE_ONE, THREAD_PICTURE_SOME, SENT_WORDS, start as momentStart, streamed, failed as momentFailed, canStream } from "../../askMoment.js";
import { waitPeek, waitReady } from "../../askWait.js";
import { whoWaits } from "../../waitXobe.js";
import type { CallColourName } from "../../callXobe.js";
import { showNodes } from "../../show.js";
import { free, NEXT_TAP, nextAsks, type NextOpts, stands } from "../../askNext.js";
import { verbatim } from "../../../verbatim.js";
import { answerBlocks, answerShare, shownWords, turnActions, bubble, clearState, clockOf, FRESH_MS, inputBox, refresh, SCREEN_DOTS, sendField, setState, threadBreak, toast, type Turn } from "./parts.js";
import { findsCards } from "../finds.js";
import { isRoutineToken, routineCard, routineCardState } from "../routines.js";
import { didCards } from "../shell/doorCards.js";
import { orderCards, orderCardsOf } from "../sites/orderCard.js";
import { drawable, historyReaders, unseenReaders } from "../sites/forYou.js";
import { loadReaders, type Reader } from "../sites/data.js";
import { loadTrace, UNSEEN_MOST } from "../sites/dossier.js";
import type { ComputerTaskCard } from "../../../../computer/service.js";
import type { ErrandView } from "../../../../errands/service.js";
import { computerCard } from "./computerCard.js";
import { errandCard } from "./errandCard.js";
import { makeCard, type MakeShown, startCard, under } from "./makeCard.js";
import { drawStage, type DrawnStage, GO, HOLD, MARK, markOf, once, pressed, stageNode, stays, workingLine } from "../../inChat.js";
import { cardOf, type MakeCard } from "../../../../bots/cards.js";
import { editThis } from "./cinemaEdit.js";
import { reuse } from "./reuse.js";
import { openMedia } from "../media.js";
import { editOn } from "../../../../cinema/switches.js";
import { readRef } from "../../../../botsBots/makeAsk.js";
import { vocab2 } from "../../../sdui2/build.js";
import { loadResearchTurn, researchNodes, researchReader, withoutReader, type ResearchShown } from "../sites/research.js";
import type { TraceReader } from "../../../../sites/dossier/types.js";
import { starterPicks } from "../../../../sites/history/plan.js";
import { askOfKept } from "../../../../sites/history/ask.js";
import { catalogFor } from "../../../../sites/catalog.js";
import type { OrderOption } from "../../../../sites/history/types.js";
import { nameOf, avatarOf } from "../shell/parts.js";
// Home's asks, drawn here because this is the screen the app opens on (see TalkData.notices).
import { homeNotices } from "../shell/home.js";
import { botFace, botFacesOn, modeHead, pinnedHead, type TalkSession } from "../shell/modeHead.js";
import { WELCOME_CARD_AFTER, WELCOME_STATE, afterWelcome, fadeInWithBox, talkFrame, welcomeFrame, welcomeMoves } from "./talkWelcome.js";
import { type DeletionState, DELETION_PATH } from "../accountGrace.js";
import { type AiConsent, AI_CONSENT_PATH } from "../firstRun/aiConsentCard.js";
import { ABOUT_PATH } from "../firstRun/aboutCard.js";
import { arrivalCard, ARRIVAL_PATH } from "../firstRun/arrivalCard.js";
import { PUSH_ASK_PATH } from "../pushAsk.js";
import type { About } from "../firstRun/parts.js";
import { canRecord, canUpload, micAsk, micKeys, pasteAdd, sending as uploading, uploadChip } from "../../media.js";
import { quietTaps, talkVoice, TALK_REFRESH, voiceOff, type TalkVoice } from "./talkVoice.js";
import { talkRealtimeFor } from "../../../../botsBots/talkLiveSwitch.js";
import { canPasteFiles, copyablePicture } from "../../copy.js";
import { SHOW_STATE } from "../../show.js";
// The insert key and its card: the ask bar's own, so a file is inserted the one way everywhere (ask.ts).
import { askFiles, boxFiles, boxSendKey, deskSendFace, FILES_ON, insertCard, insertKey, INSERT_PATHS } from "../../ask.js";
import type { TurnFile } from "../../../../botsBots/chat.js";
import { canLink, filePictureUrl, publicOrigin } from "../../../../media/link.js";
import type { TurnImage } from "../../../../botsBots/chat.js";
import { pictureKey, signMedia } from "../../../../cinema/media.js";

/** The door this screen sends everything to (routes/bots/botsTalk.ts). */
const TALK_PATH = "/v1/botsapp/talk";
/** Where the field keeps what is typed and the two chips it can carry (a MentionDraft). */
const DRAFT = "draft";
/** Where the two marks are copied before the box is cleared, so the call still has them (see `send`). */
const BOT = "toBot";
const TO = "toWho";
/** Where a file on its way, and a file on the message, are kept: the ask bar's own paths, so its card fills the same ones. */
const ATTACH = INSERT_PATHS.attach;
/**
 * THE PHONE'S CHAT GOES ON IN ONE PLACE (askMoment.ts askMomentInThread). What was sent, and the answer as it comes, are drawn at the
 * end of the thread as its own turns are, and a send that landed does not refresh: the kept turn comes in by the quiet reload the
 * send's own POST sets off (the door publishes `bot:talk`, which Talk listens to), with the Store, the scroll and the box all kept.
 *
 *   TALK_AT     the newest turn this draw of the thread has (the server writes it on every draw; a quiet reload brings the new one)
 *   TALK_WAIT   the newest turn when the person sent: the moment stays drawn while the thread still ends there (or the ask is out),
 *               and goes in the same frame the kept turn comes in
 *
 * Should the quiet reload not come (no live socket, an older build), the send refreshes after LAND_FALLBACK_MS, as it always did.
 */
const TALK_AT = "talkAt";
const TALK_WAIT = "talkWait";
const LAND_FALLBACK_MS = 4000;
/** The phone draws the moment in the thread and lands a send quietly; the window keeps its moment over the box. */
const inThread = (ctx: BotsCtx): boolean => ctx.client === "phone";
const SHOTS = INSERT_PATHS.shots;
const SIZES = INSERT_PATHS.sizes;

/**
 * WHAT IS ON THE MESSAGE IS DRAWN INSIDE THE BOX (ask.ts boxFiles), on a phone that can attach: the picture itself in a rounded
 * square with its cross, a file with its name and size, one on its way with how far it is, in a row across the top of the box.
 * A window that says BoxFiles has the same row in its box. Every other window keeps its chip and its strip above the box as they
 * were: the windows that are out draw no picture bound to state and no sideways Scroll.
 */
const filesInBox = (ctx: BotsCtx): boolean => canUpload(ctx) && (ctx.client === "phone" || canBoxFiles(ctx));
/** The most turns drawn at once. The thread keeps everything; this is what one screen carries (parts.ts SCREEN_DOTS caps its pictures). */
export const TALK_TURNS = 40;

/** What the screen reads: the thread, who "@" offers, and the cards for the newest answer that found something. */
export interface TalkData {
  turns?: ChatTurn[];
  /** These turns go back to the chat's very first: there is nothing earlier to scroll back to (GET talk `start`). */
  start?: boolean;
  /** "Hey Xo" was just heard on another screen and brought the phone here: the conversation starts as Talk opens (once). */
  wakeStart?: boolean;
  /** The chat Talk is showing (the current session), and every chat, newest first, for the head's card (shell/modeHead.ts). */
  session?: string | null;
  sessions?: TalkSession[];
  people?: Array<{ id: string; name: string; bot?: unknown }>;
  /** The everyday tools' cards for the newest answer that has any (GET /v1/everyday/finds/:id), as the Ask page reads them. */
  finds?: { turn: string; cards: Card[] } | undefined;
  /** The newest order asked for before any orders were read (did.orderWait): its picks now, and the orders pages to read. */
  orderWait?: { turn: string; options: OrderOption[]; readers: Reader[] } | undefined;
  /**
   * THE ORDERS PAGES DUE A READ ON THIS PHONE, read unseen while the thread is open, so "what did I order on …" is answered
   * from them (a site held on the phone has nobody else to read it: sites/history/service.ts readers).
   */
  readers?: Reader[];
  /** The pages of a site's dossier due a read on this phone, read unseen beside the orders pages (sites/dossier). */
  trace?: TraceReader[];
  /** The researched orders of the newest two turns that have one, by turn id (sites/research). */
  research?: Record<string, ResearchShown>;
  /** What is being made or changed in these turns, by its mark (src/cinema/make.ts): drawn on the turn (makeCard.ts). */
  makes?: Record<string, MakeShown>;
  /** What is open in the thread, under the turn it was pressed on (inChat.ts): a lesson, an order, a sign-in. */
  stage?: DrawnStage;
  /** The jobs X0 took on in these turns, by id (src/errands). Each is drawn under its newest turn only. */
  errands?: Record<string, ErrandView>;
  /** The jobs that asked which computer, by id (src/computer). */
  computers?: Record<string, ComputerTaskCard>;
  down?: boolean;
  /**
   * HOME'S ASKS, WHICH ARE NOW THIS SCREEN'S TOO, because this is the screen the app opens on (shell/home.ts homeNotices).
   *
   * They were on Home because Home was where everyone landed. Moving the landing without moving them would have been the
   * real bug in this change: the AI permission in particular is asked in ONE place and nothing may be sent to a model
   * before it is answered (privacy/aiGate.ts refuses the call) — so a Talk that landed people and never asked would have
   * met them with a refusal and no way to clear it. The microphone and keyboard card, the username card, the
   * notifications ask and the deletion notice are the same kind of thing: an ask that only Home carried.
   *
   * The cards themselves are Home's own, unchanged and drawn by the same code; only where they are shown has changed.
   */
  notices?: TalkNotices;
}

/** The reads Home's asks need, exactly as Home's own load gets them. */
export interface TalkNotices {
  arrival?: boolean;
  back?: boolean;
  leaving?: DeletionState | undefined;
  push?: boolean;
  about?: About | undefined;
  ai?: AiConsent | undefined;
}

/**
 * THE OLDER TURNS, LIGHT. A chat scrolled far back carries hundreds of turns, and one page has to fit a phone (512 KB and the rest,
 * bots/index.ts drawLoaded). Past the newest TALK_TURNS a turn keeps its words, who answered, its links and its pictures, and drops
 * what was drawn under it and what was waiting on a yes: an old answer's lists are an old day's, and its approvals were answered or
 * let go long ago. Nothing is lost: it is all kept (chat.ts), only not drawn here.
 */
export function lighten<T extends { turns?: ChatTurn[] } | undefined>(read: T, keep = TALK_TURNS): T {
  const turns = read?.turns;
  if (!read || !turns || turns.length <= keep) return read;
  const cut = turns.length - keep;
  return { ...read, turns: turns.map((t, i) => (i < cut ? lightTurn(t) : t)) };
}
const lightTurn = (t: ChatTurn): ChatTurn => {
  const { show: _show, did, ...rest } = t;
  // What was made stays where it was made: it is the answer.
  return { ...rest, ...(did?.make ? { did: { make: did.make } } : {}), approvals: [] } as ChatTurn;
};

/** Talk's data, smaller (bots/index.ts drawLoaded): every turn but the newest ten light, then their words cut short, then fewer turns. */
export function smallerTalk(d: TalkData): TalkData | null {
  const turns = d.turns ?? [];
  if (turns.length <= 10) return null;
  const old = turns.slice(0, -10);
  if (old.some((t) => (t as { show?: unknown; did?: unknown }).show || (t.did && Object.keys(t.did).some((k) => k !== "make")) || t.approvals?.length)) return lighten(d, 10);
  if (old.some((t) => t.text.length > OLD_WORDS)) {
    return { ...d, turns: [...old.map((t) => (t.text.length > OLD_WORDS ? { ...t, text: `${t.text.slice(0, OLD_WORDS).trimEnd()}…` } : t)), ...turns.slice(-10)] };
  }
  // Fewer: the newest two thirds. The chat no longer goes back to its first turn on this page, so it can be scrolled back again.
  return { ...d, start: false, turns: turns.slice(-Math.max(10, Math.floor(turns.length * 2 / 3))) };
}
/** How much of an old turn's words a squeezed page keeps. */
const OLD_WORDS = 600;

/**
 * WHAT THE SCREEN READS. One call for the thread and the "@" list (the door's own GET), and then — only where the newest
 * answer found something — one more for its cards. The cards are read for the NEWEST answer alone and never for the
 * whole thread: an older answer's flights are an old day's prices, and forty turns would be forty calls.
 */
export async function loadTalk(ctx: BotsCtx, deps: BotsDeps): Promise<TalkData> {
  // Always Xobe's thread: an old link that still names a bot (`in`) opens Xobe, which routes.
  const [read, notices, readers, trace] = await Promise.all([
    // As far back as they have scrolled (botsBots/talkWindow.ts): the newest forty at first, thirty more each time they near the top.
    deps.api<TalkData>("GET", `${TALK_PATH}?limit=${TALK_TURNS}&window=1`).then(lighten).catch(() => undefined),
    loadNotices(ctx, deps),
    loadReaders(deps, ctx.user?.id),
    loadTrace(deps, ctx.user?.id),
  ]);
  if (!read) return { down: true, notices };
  const newest = [...(read.turns ?? [])].reverse().find((t) => t.role === "bot" && t.did?.finds);
  const id = newest?.did?.finds;
  // AN ORDER WAITING ON ITS READ: the plan again (the orders may have landed since), and the read still due, for the newest one.
  const waiting = [...(read.turns ?? [])].reverse().find((t) => t.role === "bot" && t.did?.orderWait);
  // The cards, the order's plan and the research each need only the thread just read, not one another: all three at once.
  const [finds, orderWait, research, stage] = await Promise.all([
    id
      ? deps.api<{ cards: Card[] }>("GET", `/v1/everyday/finds/${encodeURIComponent(id)}`).then((r: { cards: Card[] }) => r.cards).catch(() => undefined)
      : undefined,
    waiting ? loadOrderWait(ctx, deps, waiting).catch(() => undefined) : undefined,
    loadResearched(ctx, deps, read.turns ?? []),
    drawStage(ctx, deps),
  ]);
  // An order waiting on its read draws its own reader; the rest are read here, unseen.
  const rest = readers.filter((r) => !orderWait?.readers.some((x) => x.site === r.site));
  // `in`, from a server before this change, is not read: there is no bot's own chat here.
  const { in: _in, ...thread } = read as TalkData & { in?: unknown };
  // Called by name on another screen (kit.ts wakeOf): Talk starts the conversation as it opens, once for that call.
  const wakeStart = ctx.client === "phone" && !!ctx.user?.id && (() => { try { return talkLive().claimWake(ctx.user!.id); } catch { return false; } })();
  return {
    ...thread, notices, ...(wakeStart ? { wakeStart: true } : {}), ...(finds?.length && newest ? { finds: { turn: newest.id, cards: finds } } : {}), ...(orderWait ? { orderWait } : {}),
    ...(rest.length ? { readers: rest } : {}), ...(stage ? { stage } : {}),
    ...(trace.length ? { trace } : {}), ...(Object.keys(research).length ? { research } : {}),
  };
}

/**
 * THE RUNS OF THE NEWEST TWO TURNS THAT HAVE ONE. Only the newest run that is still reading keeps its unseen read: a screen
 * draws at most two unseen SiteViews in all, and the older one says where it is and offers its picks instead. A run falls back to
 * picks for the words it was planned from: `did.orderAsk` (a bot opened it, or a short reply narrowed it), else the message before it.
 * With no orders of theirs to pick from, those are dishes for the hour or the site's search, as an order waited for gets: a look that
 * found nothing left "Looking at what Swiggy has" over an empty space.
 */
async function loadResearched(ctx: BotsCtx, deps: BotsDeps, turns: readonly ChatTurn[]): Promise<Record<string, ResearchShown>> {
  const mine = turns.flatMap((t, i) => (t.role === "bot" && t.did?.research ? [{ t, words: t.did.orderAsk ?? [...turns.slice(0, i)].reverse().find((x) => x.role === "me")?.text ?? "" }] : [])).slice(-2);
  const shown = await Promise.all(mine.map(async (m): Promise<ResearchShown> => {
    const s = await loadResearchTurn(deps, ctx, m.t.did!.research!, m.words);
    if (!s.view || !s.plan || s.plan.length) return s;
    return { ...s, plan: starterPicks([s.view.site], askOfKept(m.words), ctx.live.now, ctx.tzOffsetMinutes) };
  }));
  const out: Record<string, ResearchShown> = {};
  let reading = false;
  for (let i = mine.length - 1; i >= 0; i--) {
    const s = shown[i]!;
    const take = researchReader(ctx, s) !== undefined;
    out[mine[i]!.t.id] = take && reading ? withoutReader(s) : s;
    if (take && !reading) reading = true;
  }
  return out;
}

async function loadOrderWait(ctx: BotsCtx, deps: BotsDeps, t: ChatTurn): Promise<TalkData["orderWait"]> {
  const [site, words = ""] = (t.did?.orderWait ?? "").split("|");
  const [plan, portraits] = await Promise.all([
    deps.api<{ options?: OrderOption[] }>("POST", "/v1/botsapp/bots/sites/order/plan", { words, tz: ctx.tzOffsetMinutes }).catch(() => undefined),
    deps.api<{ readers?: Reader[] }>("GET", "/v1/botsapp/bots/sites/portraits").catch(() => undefined),
  ]);
  return { turn: t.id, options: plan?.options ?? [], readers: (portraits?.readers ?? []).filter((r) => r.site === site) };
}

/**
 * THE PICKS FOR AN ORDER ASKED BEFORE ANY ORDERS WERE READ. Read: the cards, as for any order. Not yet: the orders page read
 * here on the phone, unseen, while a card says so; the thread refreshes when it lands and the planner answers from it.
 * Nothing to read and nothing planned (the read found no orders): the site itself, opened at its search for what they named.
 */
function orderWaitCards(ctx: BotsCtx, t: ChatTurn, w: TalkData["orderWait"], room: number): Node[] {
  const [site = "", words = ""] = (t.did?.orderWait ?? "").split("|");
  const name = catalogFor(site)?.name ?? site;
  if (w && w.turn === t.id && w.options.length) return orderCardsOf(ctx, w.options);
  if (w && w.turn === t.id && w.readers.length) {
    return [card([
      row([icon("search", { size: 18 }), text(name, { size: 12, weight: 600, color: C.meta, lineHeight: 16 })], { gap: 8, alignItems: "center" }),
      text("Getting your picks", { size: 19, weight: 600, lineHeight: 24 }),
      meta(`From what you've ordered on ${name}. A moment.`, { size: 13 }),
      ...historyReaders(ctx, w.readers, { limit: room }),
    ], { gap: 10 })];
  }
  const ask = askOfKept(words);
  // The read found no orders: picks for the hour, never a question back (plan.ts starterPicks).
  return orderCardsOf(ctx, starterPicks([site], ask, ctx.live.now, ctx.tzOffsetMinutes));
}

/**
 * A BOT MADE FROM TALK (bots/blueprint/maker.ts via the door): its questions, each as a line, and a button to tap them on the
 * make screen; or the bot made, with a button that opens its page (where its Undo is).
 */
function madeCards(raw: string): Node[] {
  let m: MadeCard | null = null;
  try { m = JSON.parse(raw) as MadeCard; } catch { m = null; }
  if (!m || typeof m !== "object") return [];
  if (m.kind === "questions" && typeof m.token === "string") {
    return [card([
      text("Two quick things", { size: 15, weight: 600 }),
      ...(Array.isArray(m.asks) ? m.asks.slice(0, 2).map((a) => meta(String(a), { size: 13 })) : []),
      row([primaryButton("Answer and make it", open(SCREENS.make, { step: "ask", token: m.token }))]),
    ], { gap: 8 })];
  }
  if (m.kind === "made" && typeof m.slug === "string") {
    return [card([
      text(`${String(m.name)} is ready`, { size: 15, weight: 600 }),
      row([primaryButton(`Open ${String(m.name)}`, open(SCREENS.bot, { slug: m.slug, made: "1", said: Array.isArray(m.said) ? m.said : [] }))]),
    ], { gap: 8 })];
  }
  return [];
}

/** Home's asks, read the way Home reads them. Every one fails soft: a read that fails means that ask is simply not shown. */
async function loadNotices(ctx: BotsCtx, deps: BotsDeps): Promise<TalkNotices> {
  const [arrival, leaving, push, about, ai] = await Promise.all([
    deps.api<{ due: boolean; kind?: "first" | "back" }>("GET", ARRIVAL_PATH).catch(() => undefined),
    deps.api<DeletionState>("GET", DELETION_PATH).catch(() => undefined),
    ctx.client === "phone" ? deps.api<{ due: boolean }>("GET", PUSH_ASK_PATH).catch(() => undefined) : Promise.resolve(undefined),
    deps.api<About>("GET", ABOUT_PATH).catch(() => undefined),
    deps.api<AiConsent>("GET", AI_CONSENT_PATH).catch(() => undefined),
  ]);
  return { arrival: arrival?.due === true, back: arrival?.kind === "back", leaving, push: push?.due === true, about, ai };
}

/**
 * The bots "/" offers, from the person's own list: Talk itself and Xode left out (talkWords.ts slashBots — Talk is where
 * you are; Xode answers a project's work when it is asked for in plain words).
 */
function slashList(ctx: BotsCtx): Array<{ slug: string; name: string; color: string; kind: ReturnType<typeof botKind> }> {
  return slashBots(ctx.live.bots).map((b) => ({ slug: b.slug, name: b.name, color: b.color, kind: botKind(b.slug) }));
}

/** The one line under an answer that says who gave it: its bot's own head, its name, the time. */
function byLine(ctx: BotsCtx, t: ChatTurn): Node {
  // A turn says who answered (`by`); one that does not is Xobe's own.
  const slug = t.by?.slug ?? "tailzu";
  const name = t.by?.name ?? nameOf(ctx, slug);
  // A BotFaces phone: the bot is its face (in the colour the answer kept) and the time; the name stays in the label only.
  if (botFacesOn(ctx)) {
    return labelled(row([
      botFace(ctx, slug, 22, { ...(t.by?.color ? { colour: t.by.color } : {}) }),
      meta(clockOf(ctx, t.at), { size: 11 }),
    ], { gap: 7, alignItems: "center" }), `${name}, ${clockOf(ctx, t.at)}`);
  }
  return row([
    avatarOf(ctx, slug, 22),
    text(name, { size: 12, weight: 500, lineHeight: 16, color: t.by?.color ?? C.meta }),
    meta(clockOf(ctx, t.at), { size: 11 }),
  ], { gap: 7, alignItems: "center" });
}

/**
 * ONE TURN OF THE THREAD. A bot turn is drawn exactly as a bot's own chat draws one, with two differences: the line
 * above it says which bot answered (the thread holds every bot), and a drawing's taps go back through the DOOR rather
 * than to that bot's chat (`chat.say`, the box's own send), so what is picked is routed on its own merits.
 */
function talkTurn(ctx: BotsCtx, t: ChatTurn, o: { live: boolean; out: Pick<NextOpts, "out" | "busy">; newest: string; drawsNext: boolean; next?: ChatTurn | undefined; budget: { left: number }; finds?: TalkData["finds"]; orderWait?: TalkData["orderWait"]; research?: TalkData["research"]; waitRoom: number; underlay?: boolean; errand?: ErrandView | undefined; computer?: ComputerTaskCard | undefined; make?: ReturnType<typeof makeCard> | undefined; makes?: TalkData["makes"]; newestMade?: boolean; stage?: DrawnStage | undefined; mark: string }): Node {
  if (t.role === "me") {
    // What was sent with the words, above them, as a chat shows it: a photo as itself, any other file as its name.
    const files = t.files?.length ? [sentFiles(ctx, t.files, o.underlay === true)] : [];
    if (!t.text.trim()) return files.length ? col(files, { gap: 4 }) : bubble(ctx, t.text, true);
    if (files.length) {
      const words = bubble(ctx, t.text, true);
      return col([...files, words, ...(t.forName ? [row([meta(`for ${t.forName}`, { size: 11 })], { justifyContent: "flex-end" })] : [])], { gap: 6 });
    }
    const mine = bubble(ctx, t.text, true);
    // "@Mom …": who it was for, under the person's own bubble, so the thread says it and not only the bot's answer.
    return t.forName
      ? col([mine, row([meta(`for ${t.forName}`, { size: 11 })], { justifyContent: "flex-end" })], { gap: 4 })
      : mine;
  }
  const slug = t.by?.slug ?? "tailzu";
  // The bot's own look (its icon and head), wearing the colour the turn kept — a bot the person has since recoloured
  // still reads as itself on the answer it gave.
  const look = { ...botLook(slug), ...(t.by?.color ? { color: t.by.color } : {}) };
  const fresh = o.live && ctx.live.now - t.at < FRESH_MS;
  const drawn = t.show
    ? showNodes(ctx, t.show, {
      // Taps go back through Xobe's door, which hands an answer to a bot's own question back to that bot (botsTalk.ts askedBy).
      slug, turn: t.id, live: o.live, fresh, budget: o.budget, chat: { ...o.out, drawsNext: o.drawsNext, say: (words, picks) => sendWords(ctx, words, { newest: o.newest, ...(picks ? { picks: t.id } : {}) }) },
      ...(o.next?.role === "me" ? { picked: o.next.text } : {}),
    })
    : [];
  // The words, as every chat draws them; the lists left out where the drawing already shows them (docs/show.md section 4).
  const words = answerWords(ctx, t, look.color, drawn.length > 0);
  // A routine is not an answer: it is a card to save, and it IS this turn (docs/front-door.md, src/routines).
  const token = t.did?.routine ? openRoutine(t.did.routine) : "";
  const routine = isRoutineToken(token) ? routineCard(ctx, token, "", { here: true }) : [];
  const finds = o.finds && o.finds.turn === t.id ? findsCards(ctx, o.finds.cards) : [];
  // NOTHING HERE LEAVES THE CHAT, AND NOTHING IS PRESSED TWICE (inChat.ts): what a card opens, opens under this turn; what it sends, it sends once.
  const at = { turn: t.id, mark: o.mark };
  const here = { ...at, newest: o.live, keeps: TALK_STATE, say: (words: string, bot?: string) => free(o.out, sendWords(ctx, words, { newest: o.newest, ...(bot ? { bot } : {}) })) };
  const begin = (c: MakeCard): Node[] => (t.did?.make ? [] : [startCard(ctx, c, { ...at, color: look.color })]);
  const answer = [
    byLine(ctx, t),
    // A thing made or changed says what it is with itself: "On it." has done its work once it is there.
    // How a job went is said beside what it made (src/errands).
    ...(o.make?.replaces && !t.did?.told ? [] : words),
    ...(o.make?.nodes ?? []),
    ...(t.images?.length ? [madePictures(ctx, t.images, o.newestMade === true)] : []),
    ...drawn,
    ...routine,
    ...finds,
    // An order Talk made from their orders on a food site (src/sites/history): a card to tap, which fills the site's cart.
    ...orderCards(ctx, t.did?.order),
    ...(t.did?.orderWait ? orderWaitCards(ctx, t, o.orderWait, o.waitRoom) : []),
    // A thing they named to order, researched on the site (src/sites/research): its best pick, or where the reading is.
    ...(t.did?.research ? researchNodes(ctx, o.research?.[t.id]) : []),
    ...(t.did?.made ? madeCards(t.did.made) : []),
    // What the answer left to do, IN PLACE, as the bot's own chat draws it: the yes and no of a change that is waiting,
    // and the links to finish in another app. A turn that kept its approvals draws them here, so the row that sends
    // the person to Activity to find them is left out; a turn from before they were kept still gets that row.
    // Once something is open under it, that stands for what was pressed to open it. A card just pressed gives way to one line at once.
    ...pressed(t.id, o.mark, turnActions(ctx, o.stage ? { ...t, opens: [] } : t, { make: begin }), o.stage ? [] : [workingLine("Opening…")]),
    ...(o.errand ? [errandCard(ctx, o.errand, o.makes)] : []),
    ...(o.computer ? computerCard(o.computer) : []),
    ...didCards(ctx, t.approvals?.length && t.did ? { ...t.did, needs: 0 } : t.did, slug),
  ];
  const share = answerShare(ctx, slug, t as Turn, t.by?.name ?? slug);
  const mine = stays(once(answer, at), here), pass = stays(share, here);
  // What is open always stands in the same place in its turn, whatever the turn gains or loses above it: a phone keeps a part of a page by
  // its place, and a site X0 is working on would be opened again in another.
  return o.stage ? col([col(mine, { gap: 10 }), stageNode(o.stage, here), pass], { gap: 10 }) : col([...mine, pass], { gap: 10 });
}

/** A turn's sealed routine draft, as the card reads it (the door kept it as JSON on the turn). */
function openRoutine(raw: string): string {
  try {
    const o = JSON.parse(raw) as { token?: unknown };
    return typeof o?.token === "string" ? o.token : "";
  } catch { return ""; }
}

/**
 * The answer's words, exactly as every other chat draws them (parts.ts answerBlocks): paragraphs, and a run of "- "
 * lines as a card with the bot's colour on its edge. A turn with no words (a job started, a payment filled in) draws
 * none: its card is the answer. Where the drawing already shows the answer's own lists, they are left out of the words
 * so nothing is shown twice (docs/show.md section 4) — the words are kept whole on the turn for Share and Report.
 */
function answerWords(ctx: BotsCtx, t: ChatTurn, color: string, drawnLists: boolean): Node[] {
  if (!t.text.trim()) return [];
  // `ctx`: each paragraph selectable where the build can (copy.ts), as every chat's are.
  return answerBlocks(t.text, color, 15, { ctx, ...(drawnLists && t.show?.lists === "drawn" ? { drawn: shownWords(t.show) } : {}) });
}

/**
 * HOW MANY OF THE SCREEN'S TWO UNSEEN READS ARE TAKEN. A research read goes first, then the orders page an order is waiting
 * on; what is left goes to the rest, orders pages before pages of what is known of a site.
 */
function unseenUsed(ctx: BotsCtx, d: TalkData): { used: number; waitRoom: number } {
  // A site open in the thread is one of the phone's two, too.
  const open = d.stage && JSON.stringify(d.stage.root).includes(`"type":"${SITE_VIEW_COMPONENT}"`) ? 1 : 0;
  const research = open + Object.values(d.research ?? {}).filter((s) => researchReader(ctx, s)).length;
  const waitRoom = Math.max(0, UNSEEN_MOST - research);
  const wait = d.orderWait && !d.orderWait.options.length ? drawable(ctx, d.orderWait.readers, waitRoom).length : 0;
  return { used: research + wait, waitRoom };
}

/**
 * WHAT A PRESS IN THE THREAD CHANGES, in a few letters (inChat.ts markOf): what is being made and how far it is, what waits on a yes, and what
 * is open. A press shows until this is another, which is when what it did is on the page.
 */
function threadMark(ctx: BotsCtx, d: TalkData): string {
  return markOf([
    (d.turns ?? []).flatMap((t) => (t.did?.make ? [[t.id, t.did.make]] : [])), d.makes ?? {}, ctx.live.needs.map((n) => n.id), d.stage?.n ?? 0,
    Object.values(d.errands ?? {}), Object.values(d.computers ?? {}),
  ]);
}

/**
 * THE THREAD. Oldest first, newest at the bottom, and only the newest answer is live (its choices can be used, its
 * pictures spring in) — the same rule every chat here follows.
 */
function thread(ctx: BotsCtx, d: TalkData, cards: ReturnType<typeof madeCardsOf>): Node[] {
  // Every turn read: the window has already decided how far back (botsBots/talkWindow.ts), the older ones light (lighten).
  const turns = d.turns ?? [];
  // The newest answer's pictures take the screen's dot budget first, and every copy of a dot counts (parts.ts).
  const budget = { left: SCREEN_DOTS };
  const { waitRoom } = unseenUsed(ctx, d);
  const next = nextOf(ctx, d), mark = threadMark(ctx, d);
  const lastBot = [...turns].reverse().find((t) => t.role === "bot");
  // The person's newest turn, on the phone: what they just sent, whose pictures this phone still has (sentFiles `underlay`).
  const lastMine = inThread(ctx) ? [...turns].reverse().find((t) => t.role === "me") : undefined;
  const out: Node[] = [];
  const lastMade = [...turns].reverse().find((t) => t.images?.length || t.did?.make)?.id;
  const errandAt = new Map(turns.flatMap((t) => (t.did?.errand ? [[t.did.errand, t.id] as const] : [])));
  turns.forEach((t, i) => {
    // ONE CHAT, THROUGHOUT: a line where each session begins and where the day changes (parts.ts threadBreak).
    const line = threadBreak(ctx, turns[i - 1], t, { days: true });
    if (line) out.push(line);
    out.push(talkTurn(ctx, t, {
      out: outAt(ctx, d), newest: newestOf(d), drawsNext: next?.turn === t.id, mark, ...(d.stage?.turn === t.id ? { stage: d.stage } : {}),
      ...(cards.has(t.id) ? { make: cards.get(t.id) } : {}), ...(t.id === lastMade ? { newestMade: true } : {}),
      live: t === lastBot, next: turns[i + 1], budget, ...(d.finds ? { finds: d.finds } : {}), ...(d.orderWait ? { orderWait: d.orderWait } : {}),
      ...(d.research ? { research: d.research } : {}), waitRoom, ...(t === lastMine ? { underlay: true } : {}),
      ...(t.did?.errand && errandAt.get(t.did.errand) === t.id && d.errands?.[t.did.errand] ? { errand: d.errands[t.did.errand], ...(d.makes ? { makes: d.makes } : {}) } : {}),
      ...(t.did?.computer && d.computers?.[t.did.computer] ? { computer: d.computers[t.did.computer] } : {}),
    }));
  });
  // The next questions last of all, where the person's next words are going to stand: the one that is tapped becomes them there.
  if (next) {
    const [him] = beside(ctx, { busy: "asking", ...waiter(ctx, d) });
    out.push(nextAsks(ctx, { ...next, send: (words, key) => sendWords(ctx, words, { newest: newestOf(d), next: key }), ...(him ? { beside: him } : {}) }));
  }
  return out;
}

/**
 * WHILE SOMETHING IS OUT, OR STILL STANDS AT THE THREAD'S END for a turn the thread does not have yet (TALK_WAIT): nothing in the newest answer
 * sends a second time, and its next questions are gone.
 */
function outAt(ctx: BotsCtx, d: TalkData): Pick<NextOpts, "out" | "busy"> {
  const stood: Condition = { any: [{ truthy: SENT }, { truthy: `${SENT_FILES}.0` }] };
  return { busy: "asking", out: { any: [{ truthy: "asking" }, inThread(ctx) ? { all: [{ eq: [TALK_WAIT, newestOf(d)] }, stood] } : stood] } };
}

/** What the newest answer offers to ask next, when it is the last thing said (askNext.ts). */
function nextOf(ctx: BotsCtx, d: TalkData): NextOpts | null {
  const t = (d.turns ?? []).at(-1);
  const b = t?.role === "bot" ? t.show?.blocks.find((x) => x.type === "suggest") : undefined;
  return t && b?.type === "suggest" && b.items.length ? { ...outAt(ctx, d), turn: t.id, items: b.items } : null;
}

/**
 * WHAT IS BEING MADE OR CHANGED, turn by turn (makeCard.ts). A thing changed five times is five turns, each with the version it made; the
 * newest of them carries what is happening to it now and the buttons.
 */
function madeCardsOf(ctx: BotsCtx, d: TalkData): Map<string, ReturnType<typeof makeCard>> {
  const turns = d.turns ?? [];
  const thing = (ref: string): string => { const r = readRef(ref); return !r ? "" : "ask" in r ? "ask" : "film" in r ? r.film : "idea" in r ? r.idea : "scene" in r ? r.scene : r.edit; };
  const newest = new Map(turns.flatMap((t) => (t.did?.make ? [[thing(t.did.make), t.id] as const] : [])));
  const last = turns.at(-1)?.id, mark = threadMark(ctx, d);
  // The same version on two turns (undone, or a change that did not work and was asked again) is drawn on the later one only.
  const lastOf = new Map(turns.flatMap((t) => (t.did?.make ? [[t.did.make, t.id] as const] : [])));
  const say = (words: string): ActionRef => free(outAt(ctx, d), sendWords(ctx, words, { newest: newestOf(d) }));
  return new Map(turns.flatMap((t) => (t.did?.make && lastOf.get(t.did.make) === t.id ? [[t.id, makeCard(ctx, t.did.make, d.makes?.[t.did.make], {
    // A question is there to be tapped only while nothing has been said since.
    newest: newest.get(thing(t.did.make)) === t.id && (thing(t.did.make) !== "ask" || t.id === last), color: t.by?.color ?? C.ink, say, // Made by a job, it was begun from no card here: changing it is asked for in words.
    ...(t.did.told ? {} : { at: { turn: t.id, mark } }),
    ...(madeFrom(t) ? { from: madeFrom(t)! } : {}),
  })] as const] : [])));
}

/** The card a turn's making was begun from, which is still on it. */
const madeFrom = (t: ChatTurn): MakeCard | undefined => (t.opens ?? []).map((o) => cardOf(o.url)).find((c): c is MakeCard => c?.k === "make");

/**
 * AN EMPTY THREAD: the bot in his box with the line of the day (or, the first time, his welcome), then what you can say,
 * in your own words, and the two marks. Not a list of bots — a list of bots is the thing this screen exists to stop being
 * the first thing anybody sees.
 */
function starters(ctx: BotsCtx, welcome?: { back: boolean }, voice = false): Node[] {
  const has = (slug: string): boolean => ctx.live.bots.some((b) => b.slug === slug);
  const lines = [
    ...(has("plan") ? ["What's on tomorrow?"] : []),
    ...(has("travel") ? ["Plan three days in Goa next month"] : []),
    ...(has("code") ? ["Why is the login page slow?"] : []),
    "Sum up this week every Friday at 5",
  ];
  const under: Node[] = [
    row(lines.map((l) => chip(l, { onPress: free(outAt(ctx, {}), sendWords(ctx, l, { voice })) })), { gap: 8, flexWrap: "wrap", justifyContent: "center" }),
    col([
      row([mark("/"), meta("names a bot — /plan, /travel", { size: 12.5 })], { gap: 8, alignItems: "center" }),
      ...(hasSpaces(ctx) ? [row([mark("@"), meta("names a person — @Mom, and it is for them", { size: 12.5 })], { gap: 8, alignItems: "center" })] : []),
    ], { gap: 8, paddingTop: 6 }),
  ];
  const moving = !!welcome && welcomeMoves(ctx);
  return [
    col([
      welcome ? welcomeFrame(ctx, welcome.back) : talkFrame(ctx),
      ...(moving ? afterWelcome(under) : under),
    ], { gap: 18, alignItems: "center", paddingTop: 10 }),
  ];
}

/** One of the two marks, in a small square, as a key cap. `atText`: a bare "@" is a character here, not a catalog key. */
const mark = (ch: string): Node => row([text(atText(ch), { size: 13, weight: 600, lineHeight: 17 })], {
  width: 26, height: 26, borderRadius: 8, borderWidth: 1, borderColor: C.outline, alignItems: "center", justifyContent: "center", flexShrink: 0,
});

// ===================================================================== sending

/**
 * SENDING, which is the whole screen in one action. The words go up as the person's bubble and the box clears at once
 * (askMoment.ts), the answer is written in as it comes, and when it is whole the thread is refreshed — so the answer
 * that lands is the kept turn, with whatever the bot drew under it and whatever it left to do.
 *
 * `from` is where the words are: the draft the "/" and "@" field writes, or the plain box an older build gets. `next`: which next question
 * was tapped (askNext.ts); none, for anything typed. `picks`: the turn whose choice or form this answers; the server reads what was picked.
 */
function send(ctx: BotsCtx, o: { words: string; from: string; bot?: string; to?: string; attach?: boolean; voice?: boolean; newest?: string; next?: string; picks?: string }): ActionRef {
  const body: Record<string, unknown> = {
    message: o.picks ? "" : SENT_WORDS, ...(o.picks ? { picks: { turn: o.picks, values: `$state.${SHOW_STATE}` } } : {}), device: ctx.client, mode: "text", tz: ctx.tzOffsetMinutes,
    // THE MARKS ARE READ OFF THEIR OWN PATHS, NOT OFF THE DRAFT, and that is not tidiness.
    //
    // `momentStart` empties the box before the call goes out (that is the point of it: the words go up as a bubble and
    // the field clears at once), and for the "/" and "@" field the box IS the draft — chips and all. A body that still
    // said "$state.draft.bot" would resolve it AFTER the clear, find nothing, and send "/plan …" to no bot at all,
    // silently. So the two marks are copied beside the words first, exactly as the words themselves are (`sent`).
    ...(o.bot ? { bot: `$state.${BOT}` } : {}), ...(o.to ? { to: `$state.${TO}` } : {}),
    // The files go up with the bubble and off the box at once (askMoment.ts), so the call sends the copy that went up.
    ...(o.attach ? { attachments: SENT_ATTACHMENTS } : {}),
  };
  // On the phone the files are drawn inside the box and keep their sizes beside them (filesInBox), which go and come back with them.
  const files = o.attach ? { attach: ATTACH, shots: SHOTS, ...(filesInBox(ctx) ? { sizes: SIZES } : {}) } : undefined;
  const clear = (p: string): ActionSpec => ({ kind: "clearState", path: p });
  const over = [setState("asking", false), ...(o.bot ? [clear(BOT)] : []), ...(o.to ? [clear(TO)] : []), ...(o.picks ? [clear(SHOW_STATE)] : [])];
  const landed = seq(
    ...over,
    // No clearing of the bubble and the streamed answer here: `refresh` gives the screen a new Store when the new turns arrive, so
    // the moment goes in the same frame they appear. Clearing it now (the refresh is not waited for) left a gap, the answer
    // vanishing and the page jumping when the new tree landed.
    refresh,
  );
  // THE PHONE: no refresh. The kept turn comes in by the quiet reload (TALK_AT); the moment in the thread stays until it does. If it
  // has not come by LAND_FALLBACK_MS (the thread still ends where it did), the refresh after all — never while a voice conversation
  // is on, whose Store a refresh would end (talkVoice.ts TALK_REFRESH).
  const quietly = seq(
    ...over,
    { kind: "delay", ms: LAND_FALLBACK_MS },
    { kind: "condition", if: { eq: [TALK_AT, o.newest ?? "none"] }, then: o.voice ? TALK_REFRESH : refresh },
  );
  const call: ActionSpec = {
    // No `assignTo`: the answer that matters is the kept turn, which the refresh below brings with everything drawn
    // under it. Putting the raw reply in state as well would be a second copy of the same answer, drawn by nothing.
    kind: "callEndpoint", method: "POST", path: TALK_PATH, body,
    onSuccess: inThread(ctx) ? quietly : landed,
    // A send that failed puts the words back in the box, and the files; the marks go with them, so the chips are not lost either.
    // The "/" and "@" box keeps an object at its draft, so its words go back to the draft's `.text` (askMoment.ts failed).
    onError: momentFailed({ busy: "asking", from: o.from, ...(o.from === DRAFT ? { back: `${DRAFT}.text` } : {}), ...(files ? { files } : {}), then: toast("Couldn't reach your bots. Try again.", true) }),
  };
  const go = seq(
    ...(o.bot ? [setState(BOT, o.bot)] : []), ...(o.to ? [setState(TO, o.to)] : []),
    setState(NEXT_TAP, o.next ?? ""),
    ...momentStart({ message: o.words, from: o.from, busy: "asking", ...(files ? { files } : { bare: true }) }),
    // Where the thread ends as it goes out: the moment is drawn until it ends somewhere else (the kept turn). After the words, so
    // those of the message before are never drawn again on the way.
    ...(inThread(ctx) ? [setState(TALK_WAIT, `$state.${TALK_AT}`)] : []),
    streamed(ctx, call),
  );
  // A FILE STILL GOING UP is not on the message yet: sent now, the words would go without it and the file would land in the box
  // after them. So the send waits for it, and says so.
  return o.attach ? { kind: "condition", if: uploading, then: toast("One moment, your file is still going up."), else: go } : go;
}

/**
 * THE MOMENT IN THE PHONE'S THREAD (askMoment.ts askMomentInThread): drawn while the ask is out, and after it while the thread still
 * ends where it ended when it was sent; the kept turn coming in by the quiet reload takes its place in the same frame. The line over
 * the answer is the thread's own (byLine), for Xobe, who is working out whose it is.
 */
/**
 * WHO MAY ANSWER, as their cards draw them (kit.ts botTileSpec): each bot's own play and colour, a made bot's own Blip. Xobe routes
 * the ask, so the bot at the corner starts as Xobe's own and becomes the one the server picked as soon as it says (askMoment.ts).
 */
function answerers(ctx: BotsCtx): MomentBot[] {
  return ctx.live.bots
    .filter((b) => b.slug !== "talk" && b.slug !== "tailzu")
    .map((b) => ({ slug: b.slug, name: b.name, kind: botKind(b.slug), color: b.color, ...(b.look ? { avatar: b.look.avatar } : {}) }));
}

/** Which small creature of Xobe's waits with them on the next ask (askWait.ts): the same however often the page is drawn, another after it. */
const waiter = (ctx: BotsCtx, d: TalkData): { wait?: CallColourName } => (canStream(ctx) ? { wait: whoWaits(ctx.user?.id ?? "", newestOf(d)) } : {});

function threadMoment(ctx: BotsCtx, d: TalkData, up: boolean): Node[] {
  const slug = "tailzu", name = "Xobe";
  const head = botFacesOn(ctx)
    ? labelled(row([botFace(ctx, slug, 22)], { gap: 7, alignItems: "center" }), name)
    : row([avatarOf(ctx, slug, 22), text(name, { size: 12, weight: 500, lineHeight: 16, color: C.meta })], { gap: 7, alignItems: "center" });
  const shown: Condition = { any: [{ truthy: "asking" }, { eq: [TALK_WAIT, newestOf(d)] }] };
  // A next question that was tapped is the bubble itself (askNext.ts), or, on a phone that cannot move it there, the bubble comes in.
  const next = nextOf(ctx, d);
  const stood = next && stands(ctx, next);
  return askMomentInThread(ctx, {
    slug: "tailzu", color: C.ink, kind: "custom", who: answerers(ctx), busy: "asking", line: "Working on it…", files: up, head, shown, ...waiter(ctx, d),
    ...(stood ? { stood } : next ? { came: { truthy: NEXT_TAP } } : {}),
  });
}

/** The newest turn the thread draws, as the conversation's state keeps it ("none" for an empty thread). */
const newestOf = (d: TalkData): string => (d.turns ?? []).at(-1)?.id ?? "none";

/** Anything with fixed words (a starter, a next question, a choice): sent as if typed. `newest`: "none" for a starter, whose thread is empty. */
function sendWords(ctx: BotsCtx, words: string, o: { voice?: boolean; newest?: string; next?: string; picks?: string; bot?: string } = {}): ActionRef {
  return seq(setState("fixed", words), send(ctx, { newest: "none", ...o, words: "$state.fixed", from: "fixed" }));
}

/** A build that draws the "/" and "@" field as Talk needs it: a bot picked by "/" becomes a chip (MentionCommands). */
const canMarks = (ctx: BotsCtx): boolean => ctx.can.has(MENTION_FIELD_COMPONENT) && ctx.can.has(MENTION_COMMANDS_CAPABILITY);

// ===================================================================== add a person, from "@"

/** Where the add-a-person card's open/closed lives, what is typed in it, and the usernames found as it is typed. */
const ADDING = "addingPerson";
const ADD_WHO = "addWho";
const ADD_FOUND = "addWhoFound";

/**
 * "@" WITH NOBODY IN IT offers "+ add people" (MentionFieldProps.addPeople), which opens a card over Xobe to add a person by
 * their username — Spaces' own search and its own door (POST .../spaces/people, one to one: docs/social.md §3), so a person is
 * added the one way everywhere. Only where "@" has people at all (Spaces on), for a build that draws the + (MentionAdd) and
 * an overlay card (motion); anything else keeps the words it has always had.
 */
const canAddPeople = (ctx: BotsCtx): boolean => canMarks(ctx) && hasSpaces(ctx) && ctx.can.has(MENTION_ADD_CAPABILITY) && canMove(ctx);

/** What went wrong adding them, in the card (cardSays.ts). */
const addSays = cardSays("addSaid");

const shutAdd: ActionRef = seq(setState(ADDING, false), clearState(ADD_WHO), clearState(ADD_FOUND), addSays.clear);

/** Adding one from Xobe: the same door as Spaces', in Xobe's words. Joined, they are in "@" at once (the refresh redraws the bar). */
function addFromXobe(username: string): ActionRef {
  return call("POST", `${BOTS_API}/spaces/people`, { username }, {
    assignTo: "added",
    ok: seq(
      { kind: "condition", if: { eq: ["added.status", "joined"] }, then: toast("You're connected. @ them any time."), else: toast("Asked. Once they say yes, they're in @.") },
      shutAdd, refresh,
    ),
    fail: addSays.sayWhy("Couldn't add them. Check the username and try again."),
  });
}

/** The card itself: over the thread, the way out at its top (firstRun/parts.ts cardBack), as the insert card is (ask.ts). */
function addPersonCard(ctx: BotsCtx): Node[] {
  if (!canAddPeople(ctx)) return [];
  const desk = ctx.client === "desktop";
  const card = botCard([cardBack(shutAdd, "Close"), col([
    col([
      text("Add a person", { size: 22, weight: 700, tracking: -0.4, lineHeight: 28 }),
      meta("By their username. Once they say yes, @ finds them here.", { size: 13 }),
    ], { gap: 4 }),
    ...personSearch({ q: ADD_WHO, found: ADD_FOUND, placeholder: "Their username", autoFocus: true, add: addFromXobe, says: addSays }),
  ], { gap: 14, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 18 })], {
    kind: "custom", color: "#5B7DB1", stageHeight: 72, overlay: true, width: desk ? 380 : 340,
    label: "Add a person", onLeave: shutAdd,
  });
  return [when({ truthy: ADDING }, card)];
}

/**
 * THE BAR. With the marks: the field that knows "/" and "@", whose draft carries the words and the two chips. Without
 * them: the plain box every build has had, which still sends everything through the same door — the marks are a way of
 * saying something faster, never the only way to say it. Plain language is the way in on every build.
 */
/** Whether Talk is listening for its name, and the way to turn it off or on again (the app writes `wakeState`). */
function wakeLine(): Node {
  const line = (words: string, act: string, on: boolean): Node => row([
    text(words, { size: 12, color: C.meta, lineHeight: 16 }),
    labelled(text(act, { size: 12, weight: 600, lineHeight: 16 }), act),
  ], { gap: 6, justifyContent: "center", alignItems: "center" }, { kind: "wakeSet", on } as ActionSpec);
  return col([
    when({ eq: ["wakeState", "listening"] }, line("Listening for \u201cHey Xo\u201d \u00b7", "Turn off", false)),
    when({ eq: ["wakeState", "off"] }, line("\u201cHey Xo\u201d is off \u00b7", "Turn on", true)),
  ]);
}

function bar(ctx: BotsCtx, d: TalkData, voice: TalkVoice | null = null): Node[] {
  const up = canUpload(ctx);
  // A file on its way, the insert key and its card: the ask bar's own, so inserting a file is one thing in one place
  // (ask.ts insertKey / insertCard). The pasted clipboard goes into whichever box this build draws.
  const box = canMarks(ctx) ? `${DRAFT}.text` : "talk";
  // THE PHONE, AND A WINDOW THAT SAYS BoxFiles: what is on the message is inside the box (filesInBox), and so is the send for a
  // photo on its own (ask.ts boxSend).
  const inBox = filesInBox(ctx);
  const sizes = inBox ? { sizes: SIZES } : {};
  // The "/" box pads its words from its top already, so its row reaches into that room; the plain box's needs its own. The window's
  // "/" field pads its words less (a 36 line in a 40 field), so its row reaches into nothing. The first picture starts where the +
  // does: 10 in on the phone, the window's 8 (7 in a plain box). The window scrolls the row sideways because it says BoxFiles.
  const deskBox = ctx.client === "desktop";
  const top = inBox
    ? deskBox
      ? boxFiles({ scroll: true, left: canMarks(ctx) ? 8 : 7, under: canMarks(ctx) ? 0 : 6 })
      : boxFiles({ scroll: canScrollX(ctx), left: 10, under: canMarks(ctx) ? -6 : 6 })
    : undefined;
  // Any other window: a file on its way, then what is on the ask with its own send (ask.ts askFiles) above the box.
  const above = (sendIt: ActionRef): Node[] => (up && !inBox ? [uploadChip(ATTACH, { wide: true }), askFiles({ send: sendIt, desk: ctx.client === "desktop" })] : []);
  // The insert key sits INSIDE the box, small, at its left: the box runs the whole width of the bar.
  const key = insertKey(ctx, box, { inside: true });
  // A picture pasted into the box goes on the message, as an inserted one does (copy.ts; PasteFiles): into the same row.
  const paste = up && canPasteFiles(ctx) ? pasteAdd({ list: ATTACH, shots: SHOTS, ...sizes, max: INSERT_PATHS.most }) : undefined;
  // The window's is over the box, at the window's foot, and no taller than the room there is: in a short window a long answer scrolls in
  // it, held at its newest words, where it would push the box off the window.
  const moment = inThread(ctx) ? null
    : col([askMoment(ctx, { slug: "tailzu", color: C.ink, kind: "custom", who: answerers(ctx), busy: "asking", line: "Working on it…", size: 15, files: up, came: { truthy: NEXT_TAP }, ...waiter(ctx, d) })],
      { maxHeight: DESK_MOMENT_MOST, overflowY: "auto", flexDirection: "column-reverse" });
  // The box's name on the account: Xobe's own (docs/drafts.md).
  const kept = keepDraft(ctx, "talk");
  const v = voice ? { voice: true } : {};
  const marks = { words: `$state.${DRAFT}.text`, from: DRAFT, bot: `$state.${DRAFT}.bot`, to: `$state.${DRAFT}.toId`, newest: newestOf(d), ...v };
  // SPEAKING (the phone): the mic writes into the box (media.ts micKeys), and beside it the voice key, which holds a conversation
  // right here (talkVoice.ts). Both stand at the box's right end while it is empty; the first word puts send there instead. Their own
  // asks come first. While a conversation is on, neither is there: the microphone is in use, and the strip above the box has its keys.
  const mics = canRecord(ctx);
  const talkKey = (size: number): Node[] => (voice ? [voice.key(size)] : []);
  const keysOf = (size: number): Node[] => (mics ? micKeys(box, { size, beside: talkKey(size) }) : talkKey(size));
  const rightKeys = (size: number): Node[] => {
    const keys = keysOf(size);
    return voice && keys.length ? [when(voiceOff, row(keys, { gap: 8, alignItems: "center" }))] : keys;
  };
  // Above the box: the mic's own card, then the voice conversation's card and its strip, which sits right on the box.
  // WHILE THEY WAIT (askWait.ts): the creature looks over the box while he thinks. The box itself and its keys are as they always are.
  const { wait } = waiter(ctx, d);
  // Not over the voice conversation's strip, which stands right on the box.
  const peek = (who: CallColourName): Node => waitPeek(ctx, who, "asking");
  const withHim = (whole: Node): Node => (wait ? col([waitReady(wait, "asking", { truthy: box }), ...(voice ? [when(voiceOff, col([peek(wait)]))] : [peek(wait)]), whole], { position: "relative", flexShrink: 0 }) : whole);
  const ask = [...(mics ? micAsk(box, "Xobe") : []), ...(voice?.above ?? [])];
  if (canMarks(ctx)) {
    const field = mentionField({
      // SHORT ENOUGH FOR ONE LINE. The field is multiline, so a placeholder that does not fit wraps and the bar stands
      // two lines tall before a word is typed, with the insert key stranded beside it. "/ a bot, @ someone" did that.
      life: "talk.compose", placeholder: "Say it…  / a bot, @ someone", draftPath: DRAFT, maxLength: 2000,
      // "/" NAMES A BOT HERE, so picking one is a chip on the message and not that bot's things to share (pick: "bot").
      pick: "bot",
      ...kept,
      bots: slashList(ctx),
      // "@" is people, and only where Spaces is on: with it off nobody is connected to anybody (docs/spaces.md).
      people: hasSpaces(ctx) ? (d.people ?? []).map((p) => ({ id: p.id, name: p.name, ...(canPersonBot(ctx) && p.bot ? { bot: p.bot as never } : {}) })) : [],
      // Nothing is shared from a bot here, so no things are ever fetched: Talk's "/" ends at the bot.
      thingsPath: "",
      commands: TALK_COMMANDS.map((c) => ({ name: c.name, line: c.line })),
      words: { people: "People", bots: "Ask a bot", empty: "Nothing here yet" },
      // Nobody in "@" yet (or nobody by that name): a + and "add people", which opens the card below (addPersonCard).
      ...(canAddPeople(ctx) ? { addPeople: { label: "add people", action: setState(ADDING, true) } } : {}),
    }, send(ctx, { ...marks, ...(up ? { attach: true } : {}) }));
    if (paste) field.on = { ...(field.on ?? {}), onPasteFiles: paste };
    const filled = col([field], { flexGrow: 1, flexShrink: 1, minWidth: 0 });
    const sendFiles = send(ctx, { ...marks, attach: true });
    // THE + AND SEND ARE A PAIR: the same size (36), the same way in from either end of the box, level. Send is the field's own
    // (MentionField: 8 in from its right on the phone, the window's 2), so the box's sides are set to match it. On the phone the
    // + keeps to the foot as the words grow, as send does (the field is 52 tall on one line, so 8 under a 36 key is level with
    // it); the window's field is one line, always, so there it is simply centred.
    const desk = ctx.client === "desktop";
    const lead = key.length ? [col(key, desk ? { alignSelf: "center" } : { alignSelf: "flex-end", paddingBottom: 8 })] : [];
    const sides = key.length ? (desk ? { pad: 8, padRight: 6, gap: 0 } : { pad: 10, padRight: 2, gap: 0 }) : { pad: 4 };
    // The mic and the talk key, where the field's own send stands once there are words: 8 in from its right, level with the +.
    // With files on the message and no words, the box's send stands there instead: the field shows its own only for words.
    const right = rightKeys(36);
    const foot = { alignSelf: "flex-end", paddingBottom: 8, paddingRight: 8 } as const;
    const noWords: Condition = { falsy: `${DRAFT}.text` };
    const trail = [
      ...(right.length ? [when(inBox ? { all: [noWords, { not: FILES_ON }] } : noWords, col(right, foot))] : []),
      ...(inBox ? [when({ all: [noWords, FILES_ON] }, boxSendKey(sendFiles, desk))] : []),
      // A window that still draws the old arrow on its own key: the airplane over it (ask.ts deskSendFace). Lit as the window
      // lights its key: for words, or a bot or a person picked.
      ...(needsSendFace(ctx) ? deskSendFace({ any: [{ truthy: `${DRAFT}.text` }, { truthy: `${DRAFT}.bot` }, { truthy: `${DRAFT}.toId` }] }, inBox ? FILES_ON : undefined) : []),
    ];
    // The window's box with the row in it stands in the page's own column, which shares a fixed height with the thread: told to
    // grow it would grow DOWN over the thread, and a box that clips (as this one does, for the row) may be squeezed to nothing. So
    // there it neither grows nor shrinks (`keep`); it is as wide as the bar anyway, as a column's children are.
    const deskFiles = desk && !!top;
    return [...(moment ? [moment] : []), ...(ctx.client === "phone" ? [wakeLine()] : []), ...above(sendFiles), ...ask, withHim(inputBox([...lead, filled, ...trail], { radius: 24, ...sides, grow: !deskFiles && !wait, ...(top ? { top, ...(deskFiles ? { keep: true } : {}) } : {}) })), ...insertCard(ctx, box, sizes.sizes ? { sizes: true } : {}), ...addPersonCard(ctx)];
  }
  // An older build: the box it already draws, sending to the same door. Plain language is the whole way in there — the
  // marks are a faster way of saying something, never the only way, so nothing is out of reach without them.
  const inIt = { newest: newestOf(d), ...v };
  const plain = sendField("talk", "talk", "Say what you need…", send(ctx, { words: "$state.talk", from: "talk", ...inIt, ...(up ? { attach: true } : {}) }), {
    desk: ctx.client === "desktop", fly: canGlyphMotion(ctx), lead: key, grow: !(deskBox && top), ...(paste ? { onPasteFiles: paste } : {}), ...kept, ...(rightKeys(40).length ? { empty: rightKeys(40) } : {}),
    // The phone: the files inside the box, and its send sends them with no words (parts.ts sendField `files`).
    ...(top ? { files: { top, on: FILES_ON } } : {}),
  });
  return [...(moment ? [moment] : []), ...above(send(ctx, { words: "$state.talk", from: "talk", ...inIt, attach: true })), ...ask, withHim(plain), ...insertCard(ctx, box, sizes.sizes ? { sizes: true } : {})];
}

// ===================================================================== the head

/**
 * THE HEAD: Xobe's name plate, or its face (shell/modeHead.ts). Nothing to pick: Xobe is the one door. One row, and short —
 * the thread is what the screen is for, and a header that took a third of the first screen (Home's does, on purpose) would
 * push the conversation off it.
 */
function head(ctx: BotsCtx, d: TalkData): Node {
  // The balloon and its card of chats, wherever the thread was read (a screen that could not read it has nothing to list).
  return modeHead(ctx, d.down ? "talk" : {
    mode: "talk", sessions: { list: d.sessions ?? [], current: d.session ?? null },
    // A video call where the live conversation is on and the phone can hold one; a meeting in the room on a phone, where it is on.
    video: canRealtimeCall(ctx) && liveFor(ctx),
    room: ctx.client === "phone" && roomOn(),
  });
}

// ===================================================================== the page

/** What the screen's state starts with: the box empty, nothing on its way, no drawing answered yet. */
export const TALK_STATE: Record<string, unknown> = {
  [DRAFT]: {}, [BOT]: "", [TO]: "", [ATTACH]: [] as unknown[], [SHOTS]: [] as unknown[], talk: "", fixed: "", asking: false, sent: null, reply: null, stopped: false,
  [ADDING]: false, [ADD_WHO]: "", [ADD_FOUND]: null,
  [SHOW_STATE]: {}, [NEXT_TAP]: "",
  // A card pressed in the thread, and the page holding still while it opens (inChat.ts).
  [GO]: "", [HOLD]: false,
};

export function talkPage(ctx: BotsCtx, d: TalkData | undefined): ReturnType<typeof page> {
  const data = d ?? { down: true };
  const turns = data.turns ?? [];
  // A routine card on the newest turn needs its own state (which bot it is for), as the Ask page gives it.
  const newest = [...turns].reverse().find((t) => t.role === "bot");
  const rt = newest?.did?.routine ? openRoutine(newest.did.routine) : "";
  // HOME'S ASKS, ON THE SCREEN THE APP NOW OPENS ON: one at a time, in Home's own order, drawn by Home's own code.
  const nt = data.notices ?? {};
  const n = homeNotices(ctx, nt.arrival === true, {
    leaving: nt.leaving, push: nt.push === true, about: nt.about, ai: nt.ai, back: nt.back === true,
  });
  // THE WELCOME, where Home's would be due: on an empty thread, the bot says hello and the box draws in around him (talkWelcome.ts).
  const welcome = n.arrival && !data.down && !turns.length;
  const moving = welcome && welcomeMoves(ctx);
  // TALK BY VOICE, RIGHT HERE (talkVoice.ts): on a phone that can talk back, the voice key and, while a conversation is on, its strip
  // over the box. Live first where Talk's live conversation is on for this person. Every other build gets Talk exactly as it was.
  const voice = data.down ? null : talkVoice(ctx, { live: liveFor(ctx) });
  const desk = ctx.client === "desktop";
  const cards = data.down ? new Map() as ReturnType<typeof madeCardsOf> : madeCardsOf(ctx, data);
  const foot = moving ? bar(ctx, data, voice).map((x) => fadeInWithBox(x)) : bar(ctx, data, voice);
  const built = page(ctx, {
    tab: "talk", title: "Xobe", nav: "talk",
    state: { ...TALK_STATE, [MARK]: threadMark(ctx, data), ...(inThread(ctx) ? { [TALK_AT]: newestOf(data), [TALK_WAIT]: "" } : {}), ...n.state, ...(moving ? WELCOME_STATE : {}), ...(rt ? routineCardState(ctx, rt, newest?.by?.slug ?? "") : {}), ...(voice?.state ?? {}) },
    ...(voice || data.stage?.actions ? { actions: { ...(data.stage?.actions ?? {}), ...(voice?.actions ?? {}) } } : {}),
    // What is open in the thread is heard of as its own page would be: a lesson being written, a video being subtitled.
    ...(data.stage?.live.length ? { live: data.stage.live } : {}),
    // Opens at the newest turn and stays there as answers come in, as a chat should (only for a build that keeps it).
    // Not while the welcome plays: its words change size, and a jump to the end would carry the head off the top. Nor, in the window,
    // with nothing said yet: what an empty chat shows is read from its top, however short the window is.
    startAtEnd: !moving && (!desk || turns.length > 0),
    // But an answer on its way does not drag it: the page holds still while it is written in, and then shows it from its start.
    // On the phone the answer is written in the thread itself, so the page follows it while it is at the end, as a chat does.
    // What opens under the newest turn is shown from its top the same way.
    holdEndWhile: inThread(ctx) ? HOLD : "asking",
    // Pull-a-bot at both ends; what is new is a turn, and new turns land at the bottom.
    pullBot: { top: true, bottom: true, newAt: "bottom", items: turns.map((t) => t.id) },
    // The topics are live/topics.ts's, where every screen's are: this thread, every bot, and Activity.
    // The head carries the notifications check where that ask is due, as Home's does (n.head), and stays over the scroll on
    // both clients (shell/modeHead.ts pinnedHead). During the hello there is only the bot: the head comes in with the box (it
    // keeps its room meanwhile, so he never moves).
    pinned: [pinnedHead(ctx, moving ? fadeInWithBox(n.head(head(ctx, data))) : n.head(head(ctx, data)))],
    body: [
      // The deletion notice comes before anything else and nothing else asks while it is up (homeNotices' own rule).
      ...n.leaving,
      // The AI permission, or the username card: whichever is due, in the one slot Home gives them.
      ...n.about,
      ...n.push,
      // The microphone and keyboard card, the first time anyone lands in the app — which is here now.
      // With the welcome, the card waits until the box is drawn, so the two never land in the same moment.
      ...(n.arrival ? arrivalCard(ctx, moving ? { after: WELCOME_CARD_AFTER } : {}) : []),
      // While a conversation is on, the thread's own taps let the quiet reload bring what they changed (talkVoice.ts quietTaps).
      // SCROLL BACK: at the top of the chat, where it began, or that there is more before it (asked for as they scroll up, or by a tap
      // on a build that cannot ask by itself).
      ...(!data.down && turns.length ? [chatTop(ctx, data)] : []),
      // "Hey Xo" from another screen: the conversation starts as this opens (talkVoice.ts vWake), and answers what was said.
      ...(data.wakeStart && voice ? [{ type: "Stack", style: { height: 0 }, on: { onAppear: "vWake" } } as Node] : []),
      ...(data.down ? [downNote()] : turns.length ? (voice ? quietTaps(thread(ctx, data, cards)) : thread(ctx, data, cards)) : sentHides(ctx, starters(ctx, welcome ? { back: nt.back === true } : undefined, !!voice))),
      // The phone: what was sent and the answer as it comes, at the end of the thread (threadMoment).
      ...(inThread(ctx) && !data.down ? threadMoment(ctx, data, canUpload(ctx)) : []),
      // Unseen: off the screen at a phone's size (forYou.ts historyReaders), so the thread looks as it did.
      ...unseenReaders(ctx, { history: data.readers ?? [], trace: data.trace ?? [], used: unseenUsed(ctx, data).used }, { quiet: true }),
    ],
    // THE BOX. In the window it stays put at the foot, with the answer being written over it, and the thread scrolls above them (kit.ts
    // deskPage `dock`): as the page's footer it was the end of what scrolls. 32 from the window's edge, as a footer is.
    ...(desk ? { dock: [col(foot, { gap: 18, paddingTop: 10, paddingBottom: 16 })] } : { footer: foot }),
    // "HEY XO": on a phone that can hold the live conversation, Talk listens for its name while it is on show (the app, by sound level;
    // a burst of speech is checked by POST /v1/botsapp/talk/wake), and being called starts the conversation (talkVoice.ts vWake).
    ...(ctx.client === "phone" && voice && canRealtimeCall(ctx) && liveFor(ctx) ? { wake: { path: "/v1/botsapp/talk/wake", onWake: "vWake", statePath: "wakeState" } } : {}),
    // ONE SURFACE on the phone: the head, the box and the tab bar float over the thread with no ground or line of their own, and
    // the thread runs under them (kit.ts floatingPage). Its ends leave room so the first and the newest turns start clear of them.
    ...(ctx.client === "phone" ? { floatEnds: TALK_ENDS } : {}),
    ...(!data.down && turns.length && !data.start ? { onStart: earlierOf(data) } : {}),
    gap: 18,
  });
  // A video that plays where it was made is a block of its own: said, so a build without it is never sent one (makeCard.ts asks first).
  return data.stage?.needs?.length || [...cards.values()].some((c) => c.v2) ? vocab2(built) : built;
}

/** Thirty more of this chat's earlier turns, the page drawn again with them (POST /v1/botsapp/talk/earlier). */
const earlierOf = (d: TalkData): ActionRef => call("POST", `${TALK_PATH}/earlier`, d.session ? { session: d.session } : {});

/**
 * THE TOP OF THE CHAT. Back at its first turn: where it began. Otherwise there is more before it: a quiet line while the page asks
 * for it as they scroll up (ScreenStart), or, for a build that cannot ask by itself, the same line as a tap.
 */
function chatTop(ctx: BotsCtx, d: TalkData): Node {
  if (d.start) return meta("This is where this chat began", { size: 12, style: { textAlign: "center", paddingVertical: 6 } });
  const words = canStart(ctx) ? "Earlier messages…" : "Show earlier messages";
  const line = row([meta(words, { size: 12, weight: canStart(ctx) ? 400 : 600 })], { justifyContent: "center", paddingVertical: 6, minHeight: 32 }, canStart(ctx) ? undefined : earlierOf(d));
  return canStart(ctx) ? line : labelled(line, "Show earlier messages");
}

/** The most of the window an answer being written takes over the box: what is left of its height after the head (72), a hundred of the
 *  thread, and the box with its room (112). */
const DESK_MOMENT_MOST = "max(160px, calc(100vh - 284px))";

/** The room the thread leaves at its ends on the phone, under the floating head and over the floating box and tab bar. */
const TALK_ENDS = { top: 72, bottom: 196 };

/** On the phone, an empty thread's starters give way to the first thing sent, which is drawn where the thread will be. */
const sentHides = (ctx: BotsCtx, nodes: Node[]): Node[] => (inThread(ctx) ? nodes.map((x) => when({ falsy: "sent" }, x)) : nodes);

/** Whether meetings in the room are on (ROOM); a config that cannot be read: no. */
function roomOn(): boolean {
  try { return getConfig().ROOM; } catch { return false; }
}

/** Whether Talk's live conversation is on for this person (the switch, the server's key, TALK_RT_ALLOW). A config that cannot be read: no. */
function liveFor(ctx: BotsCtx): boolean {
  try { return talkRealtimeFor(ctx.user?.id); } catch { return false; }
}

/** The thread could not be read: said plainly, with the way to try again. Never an empty chat pretending to be one. */
const downNote = (): Node => emptyState({
  pose: "think", title: "Couldn't open your thread", body: "Check your connection and try again.",
  action: { label: "Try again", onPress: refresh },
});

// ===================================================================== what the person sent

/**
 * THE FILES ON THE PERSON'S OWN TURN, on the right like their words. A photo is drawn as itself, by a signed link to
 * their own upload (media/link.ts), made fresh each time the thread is drawn; any other file, or a photo whose link
 * cannot be made, is a chip with its kind's glyph and its name.
 */
function sentFiles(ctx: BotsCtx, files: readonly TurnFile[], underlay = false): Node {
  const userId = ctx.user?.id ?? "";
  const pics = files.filter((f) => isPicture(f) && canLink(userId, f.id));
  const rest = files.filter((f) => !pics.includes(f));
  const size = pics.length === 1 ? THREAD_PICTURE_ONE : THREAD_PICTURE_SOME;
  return col([
    // A long press copies the picture (copy.ts), as a chat's pictures can be.
    ...(pics.length ? [row(pics.map((f) => {
      const url = filePictureUrl(userId, f.id);
      const pic = picture(url, size, size, { radius: 16, fit: "cover", background: C.surface, label: f.name });
      return copyablePicture(ctx, underlay ? underThePicture(pic, files.indexOf(f)) : pic, url, f.name);
    }), { gap: 6, flexWrap: "wrap", justifyContent: "flex-end" })] : []),
    ...rest.map((f) => row([
      row([icon(f.kind === "image" ? "camera" : "clip", { size: 14, color: C.meta }), verbatim(text(f.name, { size: 13, lineHeight: 18, lines: 1, style: { flexShrink: 1 } }))], {
        gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper,
        alignItems: "center", maxWidth: "80%",
      }),
    ], { justifyContent: "flex-end" })),
  ], { gap: 6 });
}

/**
 * UNDER THE PICTURE, THIS PHONE'S OWN COPY of it (askMoment.ts SENT_SHOTS, still in the Store when the kept turn came in by the quiet
 * reload): the picture that was in the moment stays where it was while the signed link loads over it, so nothing goes blank between
 * the two. A screen drawn afresh has no copy (the state starts empty) and draws exactly as before.
 */
function underThePicture(pic: Node, i: number): Node {
  const shot = `${SENT_SHOTS}.${i}`;
  const local = when({ truthy: shot }, {
    type: "Image", bind: { source: shot }, props: { contentFit: "cover" },
    style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
  });
  return { ...pic, children: [local, ...(pic.children ?? [])] };
}

const isPicture = (f: TurnFile): boolean => f.mime.startsWith("image/") && f.mime !== "image/svg+xml";

/**
 * A PICTURE THE BOT MADE (the cinema bot's picture engine, routes/bots/botsTalk.ts): drawn under its words by a signed link
 * made fresh each time the thread is drawn (cinema/media.ts). A tap opens it to be changed (cinemaEdit.ts), or whole where that is off;
 * the newest has Edit, Save and Reuse under it.
 */
function madePictures(ctx: BotsCtx, images: readonly TurnImage[], newest = false): Node {
  const userId = ctx.user?.id ?? "";
  const size = ctx.client === "desktop" ? 320 : images.length === 1 ? 280 : 160;
  const urlOf = (im: TurnImage): string => { try { return `${publicOrigin()}${signMedia(pictureKey(userId, im.id, im.type))}`; } catch { return ""; } };
  const all = row(images.map((im) => {
    const url = urlOf(im);
    if (!url) return box([], { width: size, height: size, borderRadius: 18, backgroundColor: C.surface });
    // A tap opens it whole; a long press copies it (copy.ts).
    return copyablePicture(ctx, labelledPress(picture(url, size, size, { radius: 18, fit: "cover", background: C.surface, label: "The picture" }), editOn() ? editThis("picture", im.id) : { kind: "openUrl", url }, "Open the picture"), url, "Picture");
  }), { gap: 8, flexWrap: "wrap" });
  const one = images.length === 1 && newest && editOn() ? images[0]! : null;
  return one && urlOf(one) ? col([all, under(editThis("picture", one.id), openMedia({ url: urlOf(one), name: "Picture", mime: one.type }), reuse("picture", one.id))], { gap: 10 }) : all;
}

/** A node that does something when pressed, with words for a screen reader. */
const labelledPress = (n: Node, onPress: ActionRef, label: string): Node => ({ ...n, on: { ...(n.on ?? {}), onPress }, props: { ...(n.props ?? {}), accessibilityLabel: label } });
