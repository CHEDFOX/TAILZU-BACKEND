/**
 * THE MOMENT AN ASK IS OUT, IN EVERY CHAT: Xode's project chat and its task bar, every bot's chat, Ask and Home's ask bar.
 *
 * The person sends: their words go up at once as their bubble (bound to `sent`) and the box is cleared. Under the bubble, the bot
 * of the chat (its colour and its look; Tailzu's own in Ask) at his corner on the left, getting it ready (`workLane`: the catalog's
 * "t.prepare" — typing, a hand at his chin, a book — and now and then out past the left edge for something and back). A build
 * without the moments: the old lane, where he carries the ask as a bag across it, trip after trip (BotBuddy act "carry").
 * Under him, what he is really doing, in a few words, from the server's own steps (`reply.step`), and Stop. When the answer's
 * first words come (`reply.text`, written in as they are written: callEndpoint `stream`, capability AskStream) he hops, waves
 * and goes off the left edge (the moment's end) and the words flow in. What happens when the
 * answer is whole is the chat's own, as before (it opens the answer, or the chat fills in). Stopped: what was written stays, marked.
 *
 *   start(...)           the actions before the call: the bubble, the box cleared, the stream reset, busy; with `files`, what was
 *                        put on the box goes with the bubble and off the box at once (SENT_ATTACHMENTS is what the call sends)
 *   streamed(ctx, call)  the call, its answer streamed where the build can
 *   failed(...)          the call's onError: stopped, it stays; else the words go back in the box and the chat's own words say why
 *   askMoment(ctx, o)    the nodes, for above the box
 *
 * A build without BotMoments or BotBuddyCarry gets today's line ("Asking Xode…") under the bubble; one without AskStream, no Stop and no
 * step line, and the whole answer at the end. No model names, no money: short, plain words.
 */
import type { ActionRef, ActionSpec, BotAvatarRef, BotTileKind, Condition, Node } from "../../../../shared/types/sdui.js";
import { ASK_STREAM_CAPABILITY, BOT_BUDDY_CARRY } from "../../../../shared/types/sdui.js";
import { STEP_BY } from "../../live/askStream.js";
import type { CallColourName } from "./callXobe.js";
import { REPLY, waitBeside, waitInLine, waitSign } from "./askWait.js";
import { botBuddy, botMoment, canBuddy, canMoments, canMove, C, col, icon, labelled, meta, row, statusMark, text, when, box, grow, FACE, type BotsCtx } from "./kit.js";

/** A build whose BotBuddy carries an ask (a lane under it). */
const canCarry = (ctx: BotsCtx): boolean => canBuddy(ctx) && ctx.can.has(BOT_BUDDY_CARRY);
/** A build that writes an answer in as it comes, and can stop it. */
export const canStream = (ctx: BotsCtx): boolean => ctx.can.has(ASK_STREAM_CAPABILITY);

/** Where the moment keeps what it shows. */
export const SENT = "sent";
export const STOPPED = "stopped";
/** The person's words, as the call sends them (the box is cleared before it goes). */
export const SENT_WORDS = `$state.${SENT}`;

/**
 * THE FILES THAT WENT WITH THEM. A photo put on the box stayed on it until the answer was whole — a minute of "did that send?",
 * with the picture still sitting above the box as if it had not. Now it goes the way the words go: copied up beside the bubble
 * the moment it is sent, the box's own list emptied, and the call sends the copy (the box is cleared before it goes, exactly as
 * for the words). A send that fails puts them back on the box.
 */
export const SENT_FILES = "sentFiles";
export const SENT_SHOTS = "sentShots";
const SENT_SIZES = "sentSizes";
export const SENT_ATTACHMENTS = `$state.${SENT_FILES}`;
/**
 * Where the box keeps what is on it: the files (sent) and their pictures on this phone (drawn). ask.ts INSERT_PATHS. `sizes`:
 * their sizes in words, for a box that draws the files inside it (ask.ts boxFiles), so a failed send puts those back too.
 */
export interface MomentFiles { attach: string; shots: string; sizes?: string }
/** As many as the box takes (ask.ts MOST). */
const MOST_FILES = 8;

/**
 * Before the call: `message` (often "$state.<box>") up as the bubble, the box emptied, the last answer's words gone, busy. `bare`: words with
 * no files, in a chat where files can go: those of the message before, which it keeps until the next (talkDoor.ts), do not stand over them.
 */
export function start(o: { message: string; from?: string; busy: string; files?: MomentFiles; bare?: boolean }): ActionSpec[] {
  return [
    ...(o.bare && !o.files ? [{ kind: "clearState", path: SENT_FILES }, { kind: "clearState", path: SENT_SHOTS }, { kind: "clearState", path: SENT_SIZES }] as ActionSpec[] : []),
    ...(o.files ? [
      { kind: "setState", path: SENT_FILES, value: `$state.${o.files.attach}` },
      { kind: "setState", path: SENT_SHOTS, value: `$state.${o.files.shots}` },
      { kind: "clearState", path: o.files.attach },
      { kind: "clearState", path: o.files.shots },
      ...(o.files.sizes ? [{ kind: "setState", path: SENT_SIZES, value: `$state.${o.files.sizes}` }, { kind: "clearState", path: o.files.sizes }] : []),
    ] as ActionSpec[] : []),
    { kind: "setState", path: SENT, value: o.message },
    { kind: "setState", path: STOPPED, value: false },
    { kind: "setState", path: REPLY, value: null },
    ...(o.from ? [{ kind: "clearState", path: o.from } as ActionSpec] : []),
    { kind: "setState", path: o.busy, value: true },
  ];
}

/** The call, its answer written in as it comes where the build can (`reply`). */
export function streamed(ctx: BotsCtx, call: ActionSpec): ActionSpec {
  return call.kind === "callEndpoint" && canStream(ctx) ? { ...call, stream: REPLY } : call;
}

/** After the chat has its answer in place (a refresh): the bubble and the streamed words go; the chat shows them now (and the files). */
export const done = (o: { files?: boolean; sizes?: boolean } = {}): ActionSpec[] => [
  { kind: "clearState", path: SENT }, { kind: "clearState", path: REPLY },
  ...(o.files ? [{ kind: "clearState", path: SENT_FILES }, { kind: "clearState", path: SENT_SHOTS }] as ActionSpec[] : []),
  ...(o.files && o.sizes ? [{ kind: "clearState", path: SENT_SIZES }] as ActionSpec[] : []),
];

/**
 * The call's onError. Stopped by the person: no longer busy, and what was written stays with "Stopped". Otherwise the words go
 * back in the box (`from`), the bubble goes, and `then` says why (the chat's own toast).
 *
 * `back`: where the words go back, when that is not `from` itself. A "/" and "@" box (MentionField) keeps an OBJECT at its draft
 * path and reads only that (the app's mentionCore fromDraft): the words written there as a plain string read as an empty box, so
 * a failed send lost them. Such a box passes its draft's `.text`.
 */
export function failed(o: { busy: string; from?: string; back?: string; files?: MomentFiles; then: ActionRef }): ActionSpec {
  return {
    kind: "condition", if: { truthy: STOPPED },
    then: { kind: "setState", path: o.busy, value: false },
    else: {
      kind: "sequence", actions: [
        { kind: "setState", path: o.busy, value: false },
        ...(o.from ? [{ kind: "setState", path: o.back ?? o.from, value: SENT_WORDS } as ActionSpec] : []),
        // The files back on the box with the words, so trying again is one tap.
        ...(o.files ? [
          { kind: "setState", path: o.files.attach, value: SENT_ATTACHMENTS },
          { kind: "setState", path: o.files.shots, value: `$state.${SENT_SHOTS}` },
          ...(o.files.sizes ? [{ kind: "setState", path: o.files.sizes, value: `$state.${SENT_SIZES}` }] : []),
          { kind: "clearState", path: SENT_FILES },
          { kind: "clearState", path: SENT_SHOTS },
          ...(o.files.sizes ? [{ kind: "clearState", path: SENT_SIZES }] : []),
        ] as ActionSpec[] : []),
        { kind: "clearState", path: SENT },
        { kind: "clearState", path: REPLY },
        o.then,
      ],
    },
  };
}

/** Stop the ask that is out: the server stops it (its words stay); the call then fails, and `failed` keeps them. */
const stop = (): ActionSpec => ({
  kind: "sequence", actions: [
    { kind: "setState", path: STOPPED, value: true },
    { kind: "callEndpoint", method: "POST", path: "/v1/ask/stop", body: { id: `$state.${REPLY}.id` } },
  ],
});

/** A bot that may answer, as its card draws it: its kind's play, its colour, and a made bot's own Blip. */
export interface MomentBot { slug: string; kind: BotTileKind; color: string; avatar?: BotAvatarRef; name?: string }

export interface MomentOpts {
  /** The chat's bot: its slug (the lane's life), colour and look. */
  slug: string;
  color: string;
  kind: BotTileKind;
  /**
   * The bots that may answer (Talk: Xobe routes the ask). Once the server has picked one (`reply.bot`, the stream's `bot`), the
   * one at the corner is THAT bot, in its own look, as on its card; until then, and for a bot not in this list, the chat's own.
   */
  who?: readonly MomentBot[];
  /**
   * Xobe's own chat: which of his small creatures waits with them (askWait.ts). It stands beside the message, then in the line, in place of
   * the bot at the corner and his lane; over the box it is the box's to draw (talkDoor.ts).
   */
  wait?: CallColourName;
  /** The state that holds while the ask is out ("asking", "sending"). */
  busy: string;
  /** Today's line, for a build that cannot carry: "Asking Xode…". */
  line: string;
  /** The bubble: ink (a chat) or a light grey (Ask). */
  bubble?: "ink" | "surface";
  /** The words' size (15 a chat, 14 a bar). */
  size?: number;
  /** Files can go with the words here (start's `files`): what went is drawn over the bubble. */
  files?: boolean;
  /**
   * While this holds, what was sent and its answer stay drawn once the ask is over (`done` was not run, because the chat's answer is
   * still on its way by a quiet reload: Talk while a voice conversation is on). Without it, they show exactly as they always have.
   */
  shown?: Condition;
  /** Holds while a next question under the answer stands for what was sent (askNext.ts), so the moment draws no bubble of its own. */
  stood?: Condition;
  /** Holds while what was sent was tapped in the thread and not typed: its bubble comes in, from where it was tapped. */
  came?: Condition;
  /**
   * How far the screen's left edge is from where the moment is drawn (the page's own side padding): the bot's corner reaches
   * out to the edge, so when he pops out he goes off the screen, not into a wall. None: the phone page's 20; the window, 0.
   */
  edge?: number;
}

/**
 * WHILE IT IS BEING WORKED OUT: the bot at his corner on the left (the catalog's "t.prepare", a loop): he types it up at a
 * laptop, thinks with a hand at his chin, has it, looks it up in a book, and now and then pops out past the left edge for
 * something and is back. He keeps to his place: the lane is no longer a walk across the screen. When the answer's first words
 * come, the moment's end: a hop and a wave, and he goes off the left edge the way he came (then he sits, out of sight).
 *
 * His stage starts BLEED past the screen's edge (and is clipped at it), so the moment's x 0, where its walls let him stand, is
 * out of sight. A build without the moments keeps the carry (the bag across the lane); one without that, the line.
 */
const BLEED = 56;
const STAGE = 240;
function workLane(ctx: BotsCtx, o: MomentOpts, height: number, size: number): Node {
  // The chat's own bot, and (Talk) each bot that may answer, shown only once the server says it is the one (whoIsIt).
  const own: MomentBot = { slug: o.slug, kind: o.kind, color: o.color };
  const whoIsIt = (make: (b: MomentBot) => Node): Node[] => {
    const others = (o.who ?? []).filter((b) => b.slug !== o.slug);
    if (!others.length) return [make(own)];
    // Picked, as the build can tell: a build that keeps the stream's `bot` has its slug; every build has the step line, which
    // starts with the answering bot's name once it is known ("Chamen · Thinking…", live/askStream.ts STEP_BY).
    const isIt = (b: MomentBot): Condition => ({ any: [
      { eq: [`${REPLY}.bot`, b.slug] },
      ...(b.name ? [{ startsWith: [`${REPLY}.step`, `${b.name}${STEP_BY}`] } as Condition] : []),
    ] });
    return [
      when({ not: { any: others.map(isIt) } }, make(own)),
      ...others.map((b) => when(isIt(b), make(b))),
    ];
  };
  if (canMoments(ctx)) {
    const edge = o.edge ?? (ctx.client === "desktop" ? 0 : 20);
    return box([
      box(whoIsIt((b) => botBuddy({
        kind: b.kind, color: b.color, ...(b.avatar ? { avatar: b.avatar } : {}), life: `prepare.${b.slug}`, width: STAGE, height, size, state: "idle", act: "settle",
        ...botMoment(ctx, "t.prepare", "loop"),
        momentEndWhen: { truthy: `${REPLY}.text` }, label: "Working on it…",
      })), { width: STAGE, marginLeft: -BLEED }),
    ], { height, marginLeft: -edge, overflow: "hidden", alignSelf: "stretch" });
  }
  const carry = canCarry(ctx) ? whoIsIt((b) => botBuddy({
    kind: b.kind, color: b.color, life: `carry.${b.slug}`, height, size, state: "idle", act: "carry",
    doneWhen: { truthy: `${REPLY}.text` }, label: "Working on it…",
  })) : [];
  return carry.length ? (carry.length === 1 ? carry[0]! : col(carry)) : row([statusMark("working", { color: o.color }), meta(o.line, { size: 13 })], { gap: 8, paddingLeft: 4 });
}

/** The creature beside the message that has just gone, where one waits here. */
export const beside = (ctx: BotsCtx, o: Pick<MomentOpts, "wait" | "busy">): Node[] => (o.wait ? [waitBeside(ctx, o.wait, o.busy)] : []);

/** The person's words, up. Tapped in the thread (`came`), they come in from there: down to over the box, or up where the thread ends. */
const upAs = (ctx: BotsCtx, o: MomentOpts, bubble: Node, fromY: number): Node[] => (o.came && canMove(ctx)
  ? [when({ all: [{ truthy: SENT }, o.came] }, { type: "Rise", props: { fromY, scaleFrom: 1, stiffness: 190, damping: 22, mass: 1 }, children: [bubble] }), when({ all: [{ truthy: SENT }, { not: o.came }] }, bubble)]
  : [when({ truthy: SENT }, bubble)]);

/** What it is doing, in a few words, and Stop; before the words the creature doing it, where one waits here (the line keeps his height throughout). */
const doingLine = (ctx: BotsCtx, o: MomentOpts): Node => row([
  ...(o.wait ? waitInLine(ctx, o.wait, o.busy) : []),
  when({ truthy: `${REPLY}.step` }, text("", { size: 13, lineHeight: 17, color: C.meta, bind: `${REPLY}.step`, lines: 1, style: { flexShrink: 1 } })),
  grow(),
  o.wait ? when({ falsy: STOPPED }, waitSign(ctx, o.wait, stop())) : labelled(box([text("Stop", { size: 13, weight: 500, lineHeight: 17, style: { fontFamily: FACE.medium } })], {
    height: 32, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: C.outline, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, stop()), "Stop"),
], { gap: 10, minHeight: o.wait ? 44 : 32 });

/** The nodes of the moment, for above the box: the bubble, the words as they come, the lane, what it is doing and Stop. */
export function askMoment(ctx: BotsCtx, o: MomentOpts): Node {
  const desk = ctx.client === "desktop";
  const size = o.size ?? 15;
  const lh = Math.round(size * 1.4);
  const busy: Condition = { truthy: o.busy };
  const ink = (o.bubble ?? "ink") === "ink";
  const bubble = row([...beside(ctx, o), box([text("", { size, lineHeight: lh, color: ink ? C.paper : C.ink, bind: SENT, lines: 4 })], {
    backgroundColor: ink ? C.ink : C.surface, borderRadius: 20, borderBottomRightRadius: 6, paddingVertical: 10, paddingHorizontal: 15, maxWidth: "86%",
  })], { justifyContent: "flex-end", ...(o.wait ? { gap: 6 } : {}) });
  // The answer's words, where the bot was: the head of them while they come (the whole answer follows in the chat).
  const words = text("", { size, lineHeight: Math.round(size * 1.45), color: C.ink, bind: `${REPLY}.text`, lines: desk ? 14 : 9 });
  const lane = o.wait ? [] : [when(busy, workLane(ctx, o, desk ? 70 : 68, desk ? 46 : 44))];
  const stream = canStream(ctx);
  const doing = stream
    ? [when(busy, doingLine(ctx, o))]
    : [];
  const and = (c: Condition): Condition => (o.shown ? { all: [c, o.shown] } : c);
  const files = sentFiles(desk);
  return col([
    ...(o.files ? [o.shown ? when(and(files.visibleIf as Condition), files) : files] : []),
    ...upAs(ctx, o, bubble, -14).map((n) => when(and(n.visibleIf as Condition), n)),
    when(and({ truthy: `${REPLY}.text` }), words),
    ...lane,
    ...doing,
    when({ all: [{ truthy: STOPPED }, { falsy: o.busy }] }, meta("Stopped", { size: 12 })),
  ], { gap: 10 });
}

/**
 * THE MOMENT INSIDE THE THREAD (the phone's chat): the same pieces as `askMoment`, drawn as the thread's own turns are, at its end, so
 * a send is the chat going on and not a second pane over the box. What was sent is the person's turn as the thread draws it (the
 * pictures at the thread's sizes, from this phone's own copy, the words in the thread's bubble, whole); the answer as it comes is the
 * bot's turn as the thread draws it (`head`: the line that says who answers, then the words at the thread's size). When the kept turn
 * comes in by the quiet reload, the moment goes in the same frame (`shown`) and the turn stands where it stood, the same size.
 *
 * Each piece is its own child of the page, so the page's gap between turns is the gap here too.
 */
export function askMomentInThread(ctx: BotsCtx, o: MomentOpts & { head?: Node; shown: Condition }): Node[] {
  const busy: Condition = { truthy: o.busy };
  const and = (c: Condition): Condition => ({ all: [c, o.shown] });
  // Exactly parts.ts `bubble(ctx, s, true)`: the kept turn's own bubble, so the words do not move when it comes in.
  const bubble = row([...beside(ctx, o), box([text("", { size: 15, lineHeight: 21, color: C.paper, bind: SENT })], {
    maxWidth: "80%", backgroundColor: C.ink, paddingVertical: 10, paddingHorizontal: 14,
    borderTopLeftRadius: 18, borderTopRightRadius: 18, borderBottomLeftRadius: 18, borderBottomRightRadius: 6,
  })], { justifyContent: "flex-end", ...(o.wait ? { gap: 6 } : {}) });
  const mine = col([
    ...(o.files ? [threadFiles()] : []),
    ...upAs(ctx, o, bubble, 14),
  ], { gap: 6 });
  // The answer's words as the kept turn's paragraphs are set (parts.ts answerBlocks at 15), under the line that says who answers.
  const words = text("", { size: 15, lineHeight: Math.round(15 * 1.45), color: C.ink, bind: `${REPLY}.text` });
  const answer = col([...(o.head ? [o.head] : []), words], { gap: 10 });
  const lane = o.wait ? [] : [when(busy, workLane(ctx, o, 68, 44))];
  const doing = canStream(ctx)
    ? [when(busy, doingLine(ctx, o))]
    : [];
  return [
    when(and({ all: [{ any: [{ truthy: SENT }, { truthy: `${SENT_FILES}.0` }] }, ...(o.stood ? [{ not: o.stood }] : [])] }), mine),
    when(and({ truthy: `${REPLY}.text` }), answer),
    ...lane,
    ...doing,
    when({ all: [{ truthy: STOPPED }, { falsy: o.busy }] }, meta("Stopped", { size: 12 })),
  ];
}

/** The thread's own picture sizes (talkDoor.ts sentFiles): 200 for one, 120 for several. */
export const THREAD_PICTURE_ONE = 200;
export const THREAD_PICTURE_SOME = 120;

/**
 * What went with the words, in the thread: each picture at the size the kept turn will draw it, from this phone's own copy (so it is
 * there at once, and the kept turn lays its own over the same copy: talkDoor.ts sentFiles), any other file as the thread's chip.
 */
function threadFiles(): Node {
  // A slot with nothing in it is not drawn at all, so it takes no gap in the row.
  const slot = (i: number, size: number): Node => when({ truthy: `${SENT_FILES}.${i}` }, col([
    when({ truthy: `${SENT_SHOTS}.${i}` }, box([{
      type: "Image", bind: { source: `${SENT_SHOTS}.${i}` }, props: { contentFit: "cover" },
      style: { width: "100%", height: "100%" },
    }], { width: size, height: size, borderRadius: 16, backgroundColor: C.surface, overflow: "hidden", flexShrink: 0 })),
    when({ all: [{ truthy: `${SENT_FILES}.${i}` }, { falsy: `${SENT_SHOTS}.${i}` }] }, row([
      icon("clip", { size: 14, color: C.meta }),
      text("File", { size: 13, lineHeight: 18, lines: 1, bind: `${SENT_FILES}.${i}.name`, style: { flexShrink: 1 } }),
    ], {
      gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: C.line, backgroundColor: C.paper,
      alignItems: "center", maxWidth: 240,
    })),
  ]));
  const rowOf = (size: number, n: number): Node => row(Array.from({ length: n }, (_, i) => slot(i, size)), {
    gap: 6, flexWrap: "wrap", justifyContent: "flex-end",
  });
  return when({ truthy: `${SENT_FILES}.0` }, col([
    when({ falsy: `${SENT_FILES}.1` }, rowOf(THREAD_PICTURE_ONE, 1)),
    when({ truthy: `${SENT_FILES}.1` }, rowOf(THREAD_PICTURE_SOME, MOST_FILES)),
  ]));
}

/**
 * What went with the words, over the bubble at the right, as the box showed it: the picture where this phone has one, the
 * kind's glyph where it does not, and on the window (which draws a picture only from the tree) a chip with the file's name.
 * Nothing at all until something is sent with files (SENT_FILES is empty otherwise).
 */
function sentFiles(desk: boolean): Node {
  const one = (i: number): Node => when({ truthy: `${SENT_FILES}.${i}` }, desk
    ? row([
      icon("clip", { size: 14, color: C.meta }),
      text("File", { size: 13, lineHeight: 17, lines: 1, bind: `${SENT_FILES}.${i}.name`, style: { flexShrink: 1 } }),
    ], {
      gap: 6, height: 32, maxWidth: 180, paddingHorizontal: 12, borderRadius: 12, backgroundColor: C.surface,
      borderWidth: 1, borderColor: C.line, alignItems: "center", flexShrink: 0,
    })
    : box([
      icon("clip", { size: 15, color: C.meta }),
      {
        type: "Image", bind: { source: `${SENT_SHOTS}.${i}` }, props: { contentFit: "cover" },
        style: { position: "absolute", left: 0, top: 0, right: 0, bottom: 0, width: "100%", height: "100%" },
      },
    ], {
      width: 56, height: 56, borderRadius: 14, backgroundColor: C.surface, borderWidth: 1, borderColor: C.line,
      alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0,
    }));
  return when({ truthy: `${SENT_FILES}.0` }, row(Array.from({ length: MOST_FILES }, (_, i) => one(i)), {
    gap: 6, flexWrap: "wrap", justifyContent: "flex-end",
  }));
}
