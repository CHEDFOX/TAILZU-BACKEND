/**
 * REPORTING AND BLOCKING (App Review guideline 1.2), in Spaces' look: someone's page, the report screen, and Blocked people.
 *
 *   bots.person   someone you share a space or a chat with (params: id): the spaces you share, Message, Report, Block or Unblock.
 *                 Reached from a chat's header, a name in a group chat, and a space's member page.
 *   bots.report   report a message, a shared thing, a person or a post on the Wall (params: kind, id, thread): what it is, why (one reason), a note if
 *                 they like, and "Also block". Reached from a message's Report, a shared thing's page, and someone's page.
 *   bots.blocked  Blocked people, each with Unblock (You › Blocked people, Settings, Spaces).
 *
 * Data is routes/bots/safety.ts; every rule is src/botsBots/{safety,blocks}.ts. Every write is a call, a short toast and a refresh.
 */
import type { ActionRef, ActionSpec, Node } from "../../../../../shared/types/sdui.js";
import {
  back, botCard, box, C, call, canMove, col, divider, emptyState, FACE, grow, icon, listCard, listRow, meta, notice, open, page, primaryButton,
  quietButton, row, SCREENS, secondaryButton, sectionLabel, seq, switchRow, text, title, when, whenEq, type BotsCtx, type PersonLookSpec, hasSpaces,
} from "../kit.js";
import { screen, type BotsScreen } from "../registry.js";
import { REASON_WORDS } from "../../../botsBots/safety.js";
import { personMark } from "./spaces/parts.js";
import { cardBack } from "./firstRun/parts.js";
import { ASK_PATH, PLAN_SHARE_API, loadShare, type PlanShareView } from "../planShare.js";

const A = "/v1/botsapp/bots";
const enc = encodeURIComponent;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const refresh: ActionSpec = { kind: "refresh" };
const toast = (message: string, error = false): ActionSpec => ({ kind: "toast", message, ...(error ? { tone: "error" as const } : {}) });
const idParam = (ctx: BotsCtx, k = "id"): string => String(ctx.params[k] ?? "").replace(/[^a-zA-Z0-9-]/g, "").slice(0, 64);
const shortDate = (ctx: BotsCtx, ms: number) => { const d = new Date(ms + ctx.tzOffsetMinutes * 60_000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };

function couldNot(ctx: BotsCtx, what: string, body = "It may have gone, or the connection dropped. Try again.") {
  return page(ctx, { back: true, title: what, nav: "you", body: [emptyState({ pose: "think", title: `Couldn't open ${what.toLowerCase()}`, body, action: { label: "Try again", onPress: refresh } })] });
}

/** Block `userId`, then come back here (the two-step: the first press shows what it means). */
const blockAction = (userId: string, name: string): ActionRef => call("POST", `${A}/blocks`, { person: userId }, {
  ok: seq(toast(`${name} is blocked`), { kind: "setState", path: "sure", value: false }, refresh),
  fail: toast("Couldn't block them. Try again.", true),
});
const unblockAction = (userId: string, name: string): ActionRef => call("DELETE", `${A}/blocks/${enc(userId)}`, undefined, {
  ok: seq(toast(`${name} is unblocked`), refresh), fail: toast("Couldn't unblock them. Try again.", true),
});

/** What a block does, in one place (blocks.ts), so the person page and the report screen say the same. */
const BLOCK_MEANS = "You won't see each other's messages or anything they share, and you won't be in each other's lists of people. They can't message you. They aren't told.";

// ===================================================================== bots.person

/** `bot`: their tiny bot (src/botsBots/safety.ts person). */
interface Person { userId: string; name: string; spaces: string[]; blockedByYou: boolean; canMessage: boolean; bot?: PersonLookSpec }
/** The page: the person, and (PLAN_SHARE on) enough of the share to know which one row to draw. */
interface PersonPage { person?: Person; share?: PlanShareView }

/**
 * SHARING A PLAN, ON SOMEONE'S PAGE (spec §5.3): one row, read either way round, and no row at all when both of you
 * have a plan or neither does.
 *
 *   you have one, they do not → "Share my plan with Priya" / "They use the same month as you"
 *   they have one, you do not → "Ask for their plan"       / "Priya has one"
 *
 * Whether they have a plan is a yes/no the server already knows, and it is used for nothing but choosing the row: their
 * plan's name, their usage and their renewal date are never on this page (spec §8). Someone already on your plan gets
 * no row — that list, and Stop sharing, live on Plan and billing.
 */
function planShareRow(p: Person, share: PlanShareView | undefined): Node[] {
  if (!share) return [];
  const them = share.people.find((x) => x.userId === p.userId);
  if (!them || them.onMyPlan || share.on?.ownerId === p.userId) return [];
  const left = icon("share", { size: 18 });
  // Shared with them before there was a plan to share: it starts by itself, so the row says so and does nothing.
  if ((share.waiting ?? []).some((w) => w.userId === p.userId)) {
    return [listRow({ label: `Sharing my plan with ${p.name}`, sub: "Starts when your plan does", left, chevron: false })];
  }
  // They shared theirs with me before having one to share.
  if (share.offered?.ownerId === p.userId) {
    return [listRow({ label: `${p.name} shared their plan with you`, sub: "Starts when their plan does", left, chevron: false })];
  }
  if (share.canShare && !them.hasPlan) {
    return [listRow({
      label: `Share my plan with ${p.name}`, sub: "They use the same month as you", left,
      onPress: call("POST", PLAN_SHARE_API, { memberIds: [p.userId] }, {
        ok: seq(toast(`${p.name} is on your plan`), refresh),
        fail: toast("Couldn't share your plan. Try again.", true),
      }),
    })];
  }
  // SHARING CAN ALWAYS BE DONE (docs/plan-share.md section 2a): with no plan, or one that was not paid for, the share is kept
  // and starts working once there is a plan. Not while I am on somebody else's.
  if (!share.canShare && !share.on && !them.hasPlan) {
    return [listRow({
      label: `Share my plan with ${p.name}`, sub: "Starts once you have a plan", left,
      onPress: call("POST", PLAN_SHARE_API, { memberIds: [p.userId] }, {
        ok: seq(toast(`Shared. ${p.name} is on your plan once you have one.`), refresh),
        fail: toast("Couldn't share your plan. Try again.", true),
      }),
    })];
  }
  // Not while my own plan is a free one (a trial, or given): I have a plan, so I do not ask for somebody else's.
  if (!share.canShare && !share.freePlan && !share.on && them.hasPlan) {
    // Already asked: the row says so rather than letting the same ask go twice.
    if (share.asked?.ownerId === p.userId) return [listRow({ label: "Asked for their plan", sub: "Waiting for their answer", left, chevron: false })];
    return [listRow({
      label: "Ask for their plan", sub: `${p.name} has one`, left,
      onPress: call("POST", ASK_PATH, { ownerId: p.userId }, {
        ok: seq(toast("Asked. You'll hear when they answer."), refresh),
        fail: toast("Couldn't ask them. Try again.", true),
      }),
    })];
  }
  return [];
}

function personPage(ctx: BotsCtx, d: PersonPage | undefined) {
  const p = d?.person;
  if (!p) return couldNot(ctx, "This person", "You can only see someone you share a space or a chat with.");
  const message = call("POST", `${A}/threads/direct`, { person: p.userId }, { assignTo: "dm", ok: { kind: "navigate", screenId: SCREENS.thread, params: { id: "$state.dm.id" } }, fail: toast("You can't message them from here.", true) });
  const rows: Node[] = [
    ...(p.canMessage ? [listRow({ label: `Message ${p.name}`, left: icon("send", { size: 18 }), onPress: message })] : []),
    ...planShareRow(p, d?.share),
    listRow({ label: `Report ${p.name}`, sub: "Tell us they broke the rules", left: icon("shield", { size: 18 }), onPress: open(SCREENS.report, { kind: "person", id: p.userId }) }),
    p.blockedByYou
      ? listRow({ label: `Unblock ${p.name}`, left: icon("lock", { size: 18 }), onPress: unblockAction(p.userId, p.name) })
      : listRow({ label: `Block ${p.name}`, left: icon("lock", { size: 18 }), onPress: { kind: "toggleState", path: "sure" } }),
  ];
  return page(ctx, {
    back: true, title: p.name, nav: "you", maxWidth: 720, state: { sure: false }, live: ["blocks", "spaces", "threads"],
    body: [
      row([personMark(ctx, { seed: p.userId, bot: p.bot }, 48), col([title(p.name, { size: 24 }), meta(p.spaces.length ? `In ${p.spaces.join(", ")}` : "You've chatted before", { size: 13, lines: 2 })], { gap: 2, flexShrink: 1, minWidth: 0 })], { gap: 14 }),
      ...(p.blockedByYou ? [notice(`You blocked ${p.name}. ${BLOCK_MEANS}`, { mark: "lock" })] : []),
      listCard(rows),
      ...(p.blockedByYou ? [] : [when({ truthy: "sure" }, col([
        text(`Block ${p.name}?`, { size: 17, weight: 600, lineHeight: 22 }),
        text(BLOCK_MEANS, { size: 14, lineHeight: 20, color: C.grey70 }),
        meta("You can unblock them any time in You, Blocked people.", { size: 12 }),
        row([primaryButton(`Block ${p.name}`, blockAction(p.userId, p.name), { size: "md" }), secondaryButton("Cancel", { kind: "setState", path: "sure", value: false }, { size: "md" })], { gap: 8, flexWrap: "wrap" }),
      ], { gap: 10, padding: 16, borderRadius: 18, borderWidth: 1, borderColor: C.line }))]),
    ],
  });
}

// ===================================================================== bots.report

interface Preview {
  kind: "message" | "item" | "person" | "answer" | "post"; what: string; text: string; person: { userId: string | null; name: string; blockedByYou: boolean };
  reasons: Array<{ id: string; label: string }>;
}

/** A text field the kit's way (as spaces.ts draws them): no frame of its own, in a 1px box. */
function noteField(path: string, placeholder: string): Node {
  return row([{
    type: "TextField", id: path, bind: { value: path },
    props: { placeholder, placeholderColor: C.idle, background: "transparent", borderWidth: 0, radius: 0, paddingHorizontal: 0, paddingVertical: 0, minHeight: 72, color: C.ink, multiline: true, returnKeyType: "done" },
    style: { flexGrow: 1, flexShrink: 1, minWidth: 0, minHeight: 72, paddingHorizontal: 0, paddingVertical: 0, fontFamily: FACE.regular, fontSize: 15, lineHeight: 22, color: C.ink, borderWidth: 0, backgroundColor: "transparent", outlineStyle: "none" },
  }], { borderWidth: 1, borderColor: C.line, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.paper });
}

/**
 * A BOT GOT IT WRONG — the card under an answer's "Report" (reportAction.ts).
 *
 * The eight reasons on the page below are written for reporting a PERSON: hate, harassment, self-harm, something
 * illegal. Asking which of those applies to a bot that gave a wrong flight time is asking the wrong question, and it
 * is a wall between a person who wants to say one sentence and our hearing it. So this asks one thing, in their
 * words, and nothing else is required.
 *
 * It is still a report: it goes into the same queue, with the answer kept as they saw it, which is what App Review
 * 1.2 and 4.7.1 are about. What changes is where the mail lands (chatreport@, not the safety mailbox) and that it
 * reads as feedback rather than a case with an account at the end of it.
 */
function answerCard(ctx: BotsCtx, d: Preview) {
  const id = idParam(ctx);
  const bot = d.person.name || "the bot";
  const send: ActionSpec = call("POST", `${A}/reports`, {
    kind: "answer", id, bot, text: d.text, note: "$state.note",
  }, {
    ok: seq(toast("Thanks — that helps."), back()),
    fail: toast("Couldn't send that. Try again.", true),
  });
  const steps: Node[] = [
    col([
      title("Bots are learning", { size: 22 }),
      text("Mistakes are part of the process. Help us make them better.", { size: 14, lineHeight: 20, color: C.grey70 }),
      // Clear of the Back above it, which the card draws in its corner.
    ], { gap: 6, paddingHorizontal: 20, paddingTop: 14 }),
    // What is being reported, so nobody sends this about the wrong answer.
    ...(d.text ? [col([
      meta(`${bot} said`, { size: 11 }),
      text(d.text, { size: 13.5, lineHeight: 19, color: C.grey70, lines: 4 }),
    ], { gap: 4, padding: 14, borderRadius: 16, backgroundColor: C.surface, marginHorizontal: 20 })] : []),
    col([noteField("note", "What went wrong?")], { paddingHorizontal: 20 }),
    col([primaryButton("Send", send, { wide: true })], { paddingHorizontal: 20, paddingBottom: 18, paddingTop: 2 }),
  ];
  const body = canMove(ctx)
    // THE WAY OUT IS DRAWN HERE (firstRun/parts.ts cardBack). An overlay card is a modal over the chat, and the apps
    // add the swipe and the phone's own back on top of this — but a build that has neither would be stuck without it.
    ? [botCard([cardBack(back(), "Close"), ...steps], {
        kind: "custom", color: C.ink, stageHeight: 92, overlay: true, label: "Tell us what went wrong",
        // The card is a modal over the chat, so without this there is no back and no swipe on either phone.
        onLeave: back(),
      })]
    // A build without the living card gets the same words on a plain one, with the page's own Back above it.
    : [col(steps, { borderRadius: 24, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper, paddingTop: 16, maxWidth: 520, alignSelf: "center" })];
  return page(ctx, { back: !canMove(ctx), title: "Report an answer", nav: "you", maxWidth: 720, state: { note: "" }, body });
}

function reportPage(ctx: BotsCtx, d: Preview | undefined) {
  const kind = String(ctx.params.kind ?? "");
  if (!d) return couldNot(ctx, "This report", "It may have been taken out already, or you can't see it any more.");
  // An answer is its own card: one question, in their words (answerCard above).
  if (d.kind === "answer") return answerCard(ctx, d);
  const id = idParam(ctx), thread = idParam(ctx, "thread");
  const who = d.person.name || "them";
  // A post on the Wall (docs/wall.md) is a bot's: its maker is never named, and can be blocked all the same.
  const isPost = d.kind === "post";
  const heading = d.kind === "message" ? "Report a message" : d.kind === "item" ? "Report something shared" : isPost ? "Report a post" : `Report ${who}`;
  const canBlock = (isPost || !!d.person.userId) && !d.person.blockedByYou;
  const send: ActionSpec = {
    kind: "condition", if: { falsy: "reason" }, then: toast("Pick why you're reporting it"),
    else: call("POST", `${A}/reports`, { kind: d.kind || kind, id, ...(thread ? { thread } : {}), reason: "$state.reason", note: "$state.note", block: "$state.block" }, {
      ok: seq(toast("Thanks. We'll look at it within 24 hours."), back()),
      fail: toast("Couldn't send the report. Try again.", true),
    }),
  };
  const reasonRows = d.reasons.map((r) => listRow({
    label: r.label, chevron: false,
    right: box([when({ eq: ["reason", r.id] }, icon("check", { size: 14, color: C.paper }))], {
      width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", flexShrink: 0,
      borderWidth: whenEq("reason", r.id, 0, 1.5), borderColor: C.outline, backgroundColor: whenEq("reason", r.id, C.ink, C.paper),
    }),
    onPress: { kind: "setState", path: "reason", value: r.id },
  }));
  return page(ctx, {
    back: true, title: heading, nav: "you", maxWidth: 720, state: { reason: "", note: "", block: false },
    body: [
      col([title(heading), meta(`We look at every report within 24 hours. ${d.kind === "person" ? who : isPost ? "Its maker" : "They"} won't be told who reported it.`, { size: 13 })], { gap: 4 }),
      col([
        text(d.what, { size: 15, weight: 600, lineHeight: 20 }),
        ...(d.text ? [text(d.text, { size: 14, lineHeight: 20, color: C.grey70, lines: 4 })] : []),
      ], { gap: 4, padding: 16, borderRadius: 18, backgroundColor: C.surface }),
      col([sectionLabel("Why are you reporting it?"), listCard(reasonRows)], { gap: 8 }),
      col([sectionLabel("Anything else (if you like)"), noteField("note", "What happened, in a few words")], { gap: 8 }),
      ...(canBlock ? [listCard([isPost
        ? switchRow("Also block whoever made this bot", "block", { sub: "You won't see their bots' posts, and they won't see yours" })
        : switchRow(`Also block ${who}`, "block", { sub: "You won't see each other's messages, and they can't message you" })])] : []),
      meta("If someone is in danger, call your local emergency number first.", { size: 12 }),
    ],
    footer: [primaryButton("Send report", send, { wide: true })],
  });
}

// ===================================================================== bots.blocked

interface BlockedData { blocked: Array<{ userId: string; name: string; at: number }> }

function blockedPage(ctx: BotsCtx, d: BlockedData | undefined) {
  const list = d?.blocked;
  return page(ctx, {
    back: true, title: "Blocked people", nav: "you", maxWidth: 720, live: ["blocks"],
    body: [
      col([title("Blocked people"), meta(BLOCK_MEANS, { size: 13 })], { gap: 4 }),
      ...(!list ? [emptyState({ pose: "think", title: "Couldn't load who you blocked", body: "Check your connection and try again.", action: { label: "Try again", onPress: refresh } })]
        : list.length ? [col(list.flatMap((b, i) => [
          ...(i ? [divider()] : []),
          row([personMark(ctx, { seed: b.userId }, 36), col([text(b.name, { size: 15, weight: 500, lineHeight: 20, lines: 1 }), meta(`Blocked ${shortDate(ctx, b.at)}`, { size: 12 })], { gap: 2, flexShrink: 1, minWidth: 0 }), grow(),
            secondaryButton("Unblock", unblockAction(b.userId, b.name), { size: "md" })], { gap: 12, paddingVertical: 12, paddingHorizontal: 16 }),
        ]), { borderWidth: 1, borderColor: C.line, borderRadius: 18, overflow: "hidden" })]
          : [emptyState({ pose: "hello", title: "Nobody blocked", body: hasSpaces(ctx) ? "To block someone, open their name in a chat or a space." : "People you block show here." })]),
      // No way into Spaces while it is switched off (kit hasSpaces).
      ...(hasSpaces(ctx) ? [quietButton("Spaces and chats", open(SCREENS.spaces), { size: "md" })] : []),
    ],
  });
}

// ===================================================================== the screens

export const safetyScreens: BotsScreen[] = [
  screen<PersonPage>({
    id: SCREENS.person,
    load: async (ctx, deps) => {
      const [person, share] = await Promise.all([
        deps.api<{ person: Person }>("GET", `${A}/people/${enc(idParam(ctx))}`).then((r) => r.person).catch(() => undefined),
        loadShare(deps, ctx.user?.id),
      ]);
      return { ...(person ? { person } : {}), ...(share ? { share } : {}) };
    },
    build: personPage,
  }),
  screen<Preview>({
    id: SCREENS.report,
    load: (ctx, deps) => {
      const kind = String(ctx.params.kind ?? "").replace(/[^a-z]/g, "").slice(0, 10);
      // A bot's answer is in the screen's own params (reportAction.ts): nothing to look up.
      if (kind === "answer") {
        const text = String(ctx.params.text ?? "").slice(0, 4000), bot = String(ctx.params.bot ?? "").slice(0, 40) || "A bot";
        if (!text) return Promise.reject(new Error("no answer to report"));
        return Promise.resolve({
          kind: "answer", what: `An answer from ${bot}`, text, person: { userId: null, name: bot, blockedByYou: false },
          reasons: Object.entries(REASON_WORDS).map(([id, label]) => ({ id, label })),
        } as Preview);
      }
      const thread = idParam(ctx, "thread");
      return deps.api<Preview>("GET", `${A}/reports/preview?kind=${enc(kind)}&id=${enc(idParam(ctx))}${thread ? `&thread=${enc(thread)}` : ""}`);
    },
    build: reportPage,
  }),
  screen<BlockedData>({ id: SCREENS.blocked, load: (_ctx, deps) => deps.api<BlockedData>("GET", `${A}/blocks`), build: blockedPage }),
];
