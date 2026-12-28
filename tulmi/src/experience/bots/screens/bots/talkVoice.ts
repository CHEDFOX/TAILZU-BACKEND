/**
 * TALK BY VOICE, INSIDE TALK (talkDoor.ts places what this file makes; docs/talk-door.md section 6e). The person taps the voice key
 * in Talk's box and stays where they are: the thread is still there and keeps up as the conversation is kept on it, the box still
 * types and sends, and a small strip just above the box says what is going on and holds two keys, pause and End. Hands free, with
 * Xobe, which routes what is said to the bot it is for, as it routes what is typed.
 *
 * LIVE FIRST, TURNS AS THE FALLBACK. A store build that can hold a live call (kit canRealtimeCall: VoiceRealtime) for a person Talk's
 * live conversation is on for (botsBots/talkLiveSwitch.ts) holds ONE live conversation, exactly as Nudj's call does (planCall.ts
 * `rt`): the phone talks straight to the voice service (voiceCall), both sides speak, either can talk over the other, and nobody taps
 * between turns. Every question goes through Talk's own door, on the server (botsBots/talkLive.ts). If the live part cannot start, or
 * breaks, it carries on turn by turn with no tap: planCall.ts's turn-by-turn call with Talk's door (voiceLive once, the door, `speak`
 * loud with onDone, listen again). Every other phone that can talk back gets the turns alone.
 *
 * WHY IT CAN LIVE ON THE CHAT SCREEN AT ALL. A voice session belongs to the screen's Store: the app ends the live call, the turn's
 * listening and the speech when the Store goes (ScreenHost leaveCall, leaveVoice, leaveSpeech), and a QUIET live reload keeps the
 * Store (live.ts reloadQuietly) and keeps every state path that was changed on this screen since the server last said it
 * (liveCore.ts mergeLiveState). So the thread is reloaded under a conversation that carries on. Three rules follow, and talkDoor.ts
 * keeps them:
 *
 *   ONE PREFIX. Everything the conversation writes is under `v` (VOICE below), never a top-level path: the merge then keeps it as
 *   changed here, it never meets the mic key's `voice`, `level`, `micAsk`, `micBlocked` or anything of TALK_STATE, and its words are
 *   never mistaken for typing (live.ts holds a reload back while top-level words change with the keyboard up).
 *   NO REFRESH WHILE IT IS ON. A `refresh` action is not quiet: it gives the screen a new Store, which ends the conversation. A typed
 *   send while one is on waits for the quiet reload its own POST sets off (the door publishes `bot:talk`, which Talk listens to).
 *   NO onAppear. Nothing here starts by itself: the key starts it, and a reload draws the same tree with the state it had.
 *
 * Navigating away ends it (a bot's page, Activities, a link): the app ends a screen's call, listening and speech when its Store goes, and the live call's leaveCall
 * posts `/stop` itself.
 *
 * The state, all under `v`:
 *
 *   phase    off · connecting · listening · thinking · speaking · idle · ended   (off: no conversation; idle/ended: paused)
 *   mode     "rt" while the live part is on or paused, "turns" once it has fallen back (live builds only)
 *   rt       the live call's own state ({ spoke }), which its fallback reads
 *   asked    live: the person's last words; turns: what was heard, sent to the door
 *   said     what the bot is saying (live: as it is said; turns: the answer without its marks, turn.shown)
 *   heard    the turn's words, as voiceLive heard them;  listen  voiceLive's own state
 *   turn     the door's whole answer for a spoken turn (shell.text, spoken, shown, more: botsBots/talkSpoken.ts)
 *   card     the microphone card is open;  blocked  the microphone is refused for good (the card offers Settings)
 *
 * A build without the pieces (canTalkVoice), and the window, never see any of this: Talk is exactly what it was for them.
 */
import { tzOr } from "../../../../clock/clock.js";
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, box, canCall, canRealtimeCall, canVoice, card, col, icon, labelled, liveWords, mark, movingMark, primaryButton, row, seq, canGlyphMotion,
  statusMark, text, voiceCall, voiceCallSet, voiceLive, voiceStop, when,
} from "../../kit.js";
import { MIC_ASK } from "../../media.js";
import { avatarOf } from "../shell/parts.js";
import { setState, toast } from "./parts.js";
import { whoSegment } from "../../../../botsBots/talkLiveWords.js";
import { topicsForScreen, topicsForWrite } from "../../../../live/topics.js";

/** The door Talk sends to (routes/bots/botsTalk.ts). */
const TALK_PATH = "/v1/botsapp/talk";
/** The live conversation's doors (routes/bots/talkLive.ts): the view the phone reads, and the start, with who and the clock in it. */
const LIVE_VIEW = `${TALK_PATH}/live`;

/**
 * WHY A LIVE CALL FELL BACK, SAID IN PLAIN WORDS, from the server alone (no app update): it asks the call's view, which keeps how
 * the last try to start went (botsBots/talkLive.ts `tried`). The phone's own words come first where a newer build wrote them
 * (`<base>.why`). Then: the server's refusal; the server started it but the phone could not connect; or it never reached the server,
 * so the phone's microphone or network stopped it. `lead` begins each line ("The video call couldn't start:").
 */
export function sayWhyItFell(base: string, lead: string, after = ""): ActionSpec {
  const t = (m: string): ActionSpec => toast(`${lead} ${m}${after}`, true) as ActionSpec;
  const cond = (path: string, then: ActionRef, otherwise: ActionRef): ActionSpec => ({ kind: "condition", if: { truthy: path }, then, else: otherwise } as ActionSpec);
  const explain = cond(`${base}.why`, t(`$state.${base}.why.`),
    cond(`${base}.lv.tried.why`, t(`the server said: $state.${base}.lv.tried.why`),
      cond(`${base}.lv.tried.ok`, t("it reached Xobe, but the connection from this phone couldn't be made. Try Wi-Fi or mobile data."),
        t("it never reached Xobe: something on this phone (the microphone or the network) stopped it."))));
  return { kind: "callEndpoint", method: "GET", path: LIVE_VIEW, assignTo: `${base}.lv`, onSuccess: explain, onError: t("it couldn't start just now.") } as ActionSpec;
}
const livePath = (w: Who, tz: number): string => `${LIVE_VIEW}/${whoSegment(w.in)}/${tzOr(tz)}`;

/** Where the conversation keeps everything: one object in Talk's state (see the top of this file). */
export const VOICE = "v";
const P = (k: string): string => `${VOICE}.${k}`;
const PHASE = P("phase");
const MODE = P("mode");

/** A phone that listens with live words (canVoice) and answers out loud (canCall: speak loud and onDone, voiceLive duplex). */
export const canTalkVoice = (ctx: BotsCtx): boolean => ctx.client === "phone" && canVoice(ctx) && canCall(ctx);

const ACTIVE = ["connecting", "listening", "thinking", "speaking"];
const PAUSED = ["idle", "ended"];
/** A conversation is on: any phase but off. Written as the phases it can be, so a state without `v` reads as off. */
export const voiceOn: Condition = { in: [PHASE, [...ACTIVE, ...PAUSED]] };
export const voiceOff: Condition = { not: voiceOn };

/** Who this is with: Xobe, always (`in` stays empty; the live view's path keeps its shape). */
interface Who { slug: string; name: string; in: string }

const cond = (c: Condition, then: ActionRef, otherwise?: ActionRef): ActionSpec =>
  ({ kind: "condition", if: c, then, ...(otherwise ? { else: otherwise } : {}) });
const mic = (granted: ActionRef, denied: ActionRef): ActionSpec =>
  ({ kind: "checkPermission", permission: "microphone", onGranted: granted, onDenied: denied } as ActionSpec);

/** What Talk needs to place the conversation: its state, its actions, and the three things it draws. */
export interface TalkVoice {
  state: Record<string, unknown>;
  actions: Record<string, ActionSpec>;
  /** The voice key, for the box's right end (shown only while no conversation is on). */
  key: (size: number) => Node;
  /** Above the box: the microphone card, then the strip. */
  above: Node[];
}

/**
 * THE CONVERSATION FOR THIS TALK, or null where it cannot be held (canTalkVoice). `live`: Talk's live conversation is on for this
 * person (talkLiveSwitch.ts); with a phone that can hold one it is live first. Always with Xobe.
 */
export function talkVoice(ctx: BotsCtx, o: { live: boolean }): TalkVoice | null {
  if (!canTalkVoice(ctx)) return null;
  // Always Xobe: it is the one door, and routes what is said to whichever bot it is for.
  const w: Who = { slug: "tailzu", name: "Xobe", in: "" };
  const rt = o.live && canRealtimeCall(ctx);
  return {
    state: {
      [VOICE]: {
        phase: "off", asked: "", said: "", heard: "", listen: "", turn: null, card: false, blocked: false,
        ...(rt ? { mode: "rt", rt: { spoke: false } } : {}),
      },
    },
    actions: rt ? liveActions(ctx, w) : turnActions(ctx, w),
    key: (size) => voiceKey(size, canGlyphMotion(ctx)),
    above: [micCard(w), strip(ctx, w, rt)],
  };
}

// ===================================================================== the actions

/** Paused: the strip says so, and a tap on it (or the mic key in it) talks again. */
const idle = setState(PHASE, "idle");
/** No conversation, and the card that says why first: the microphone is not allowed yet. */
const askFirst = seq(setState(PHASE, "off"), setState(P("card"), true)) as ActionSpec;

/** The turns (planCall.ts talkActions' turns, with Talk's door). Every name starts with `v`: Talk's own actions never meet them. */
function turnActions(ctx: BotsCtx, w: Who): Record<string, ActionSpec> {
  const ask: ActionSpec = {
    kind: "callEndpoint", method: "POST", path: TALK_PATH,
    body: { message: `$state.${P("asked")}`, device: ctx.client, mode: "voice", tz: ctx.tzOffsetMinutes, ...(w.in ? { in: w.in } : {}) },
    assignTo: P("turn"), stay: true,
    onSuccess: "vSpoke",
    onError: seq(cond({ eq: [PHASE, "thinking"] }, idle), cond({ truthy: "lastError.message" }, toast("$state.lastError.message", true), toast("Couldn't hear back. Tap to talk again.", true))),
  } as ActionSpec;
  return {
    // THE VOICE KEY: a second tap while the card is open closes it; otherwise listening where the microphone is allowed, else the card.
    vTap: cond({ truthy: P("card") }, setState(P("card"), false), seq(setState(MIC_ASK, false), mic("vListen", askFirst))),
    vTalk: mic("vListen", askFirst),
    vListen: seq(setState(P("card"), false), setState(PHASE, "listening"), voiceLive({
      mode: "once", statePath: P("listen"), into: P("heard"), silenceMs: 1000, duplex: true, onHeard: "vReply",
      onEnd: cond({ eq: [PHASE, "listening"] }, idle),
      onBlocked: seq(askFirst, setState(P("blocked"), true)),
      onError: seq(idle, toast("$event", true)),
    })) as ActionSpec,
    // `primed`: the card is the one explanation and its Continue the only way here, so the phone goes straight to the system.
    vAskMic: {
      kind: "requestPermission", permission: "microphone", primed: true, onGranted: "vListen",
      onDenied: seq(setState(P("card"), false), toast(`${w.name} can't hear you yet. Allow the microphone to talk.`)),
      onBlocked: setState(P("blocked"), true),
    } as ActionSpec,
    // What was heard is what they asked; the last answer goes.
    vReply: seq(setState(P("asked"), `$state.${P("heard")}`), setState(P("said"), ""), setState(PHASE, "thinking"), ask) as ActionSpec,
    // The answer in the strip (its marks off) and said out loud. Only if it is still waited for: a pause or End meanwhile wins.
    vSpoke: cond({ eq: [PHASE, "thinking"] }, seq(setState(P("said"), `$state.${P("turn")}.shown`), setState(PHASE, "speaking"),
      { kind: "speak", text: `$state.${P("turn")}.spoken`, loud: true, onDone: "vAfter" })),
    // Said, or stopped: listening again, unless a pause or End moved on meanwhile.
    vAfter: cond({ eq: [PHASE, "speaking"] }, mic("vListen", idle)),
    // PAUSE: nothing more heard or said; the phase moves first, so the speech's own onDone (vAfter) finds it paused. Paused: talk.
    vPress: cond({ in: [PHASE, ACTIVE] }, seq(idle, voiceStop(), { kind: "stopMedia" }), "vTalk"),
    // END: nothing more heard or said, and the strip goes. Talk stays as it is.
    vEnd: seq(setState(PHASE, "off"), voiceStop(), { kind: "stopMedia" }, setState(P("card"), false)) as ActionSpec,
  };
}

/**
 * THE LIVE CONVERSATION'S ACTIONS, over the turn ones (planCall.ts talkActions `rt`). The turn actions all stay: `vFallback` lands in
 * them with no tap.
 */
function liveActions(ctx: BotsCtx, w: Who): Record<string, ActionSpec> {
  const turns = turnActions(ctx, w);
  const path = livePath(w, ctx.tzOffsetMinutes);
  // The server is told the live part is over (it hangs up at once): the phone's own end sends nothing by itself.
  const stopIt: ActionSpec = { kind: "callEndpoint", method: "POST", path: `${path}/stop`, body: {}, stay: true } as ActionSpec;
  const live = (resume: boolean): ActionSpec => voiceCall({
    path, viewPath: LIVE_VIEW, ...(resume ? { resume: true } : {}),
    statePath: P("rt"), phasePath: PHASE, saidPath: P("said"), heardPath: P("asked"), whyPath: P("why"),
    // The server ended it (nobody spoke for a while, the hard length, the AI permission): paused, and a tap resumes.
    onEnded: idle, onIdle: idle, onFallback: "vFallback",
    onBlocked: seq(askFirst, setState(P("blocked"), true)),
  });
  const turnsNow: Condition = { eq: [MODE, "turns"] };
  return {
    ...turns,
    // THE VOICE KEY: a fresh conversation is live first, whatever the last one fell back to.
    vTap: cond({ truthy: P("card") }, setState(P("card"), false), seq(setState(MIC_ASK, false), setState(MODE, "rt"), mic("vCall", askFirst))),
    vCall: seq(setState(P("card"), false), live(false)) as ActionSpec,
    // "HEY XO" (the screen's `wake`): called by name, the conversation starts as the key would start it, and answers what came with it.
    vWake: seq(setState(P("card"), false), setState(MODE, "rt"), mic("vCall", askFirst)) as ActionSpec,
    vResume: seq(setState(P("card"), false), live(true)) as ActionSpec,
    // The live part could not start, or broke: the turns take over and listen at once.
    // Said once, in the phone's own words, so a live voice that never starts is not a silent mystery (a build that writes why).
    vFallback: seq(setState(MODE, "turns"), sayWhyItFell(VOICE, "Live voice couldn't start:", " Taking turns instead."), mic("vListen", askFirst)) as ActionSpec,
    // Tap to talk: the turns' own after a fallback; the same conversation again while it is live.
    vTalk: cond(turnsNow, turns.vTalk!, mic("vResume", askFirst)),
    vAskMic: { ...(turns.vAskMic as Record<string, unknown>), onGranted: "vGo" } as ActionSpec,
    vGo: cond(turnsNow, "vListen", "vCall"),
    // A pause: the live part ends and the server hangs up; Tap to talk resumes it.
    vPause: seq(idle, voiceCallSet("end"), stopIt) as ActionSpec,
    vPress: cond(turnsNow, turns.vPress!, cond({ in: [PHASE, ACTIVE] }, "vPause", "vTalk")),
    // END: the live part, the turns, any sound; the next tap starts afresh, live.
    vEnd: seq(setState(PHASE, "off"), voiceCallSet("end"), stopIt, voiceStop(), { kind: "stopMedia" }, setState(P("card"), false), setState(MODE, "rt")) as ActionSpec,
  };
}

// ===================================================================== the thread's own taps

/**
 * WHERE A WRITE GOES, AS THE ROUTE TABLE NAMES IT. live/topics.ts topicsForWrite reads a route's pattern ("/v1/code/jobs/:id/answer"),
 * and a tree only has the address it calls; the few patterns with a name in them are put back here. Anything else is read as it is.
 */
export function routeOf(path: string): { route: string; params: Record<string, string> } {
  const p = String(path ?? "").split("?")[0]!;
  const job = /^\/v1\/code\/jobs\/([^/]+)(\/.*)?$/.exec(p);
  if (job) return { route: `/v1/code/jobs/:id${job[2] ?? ""}`, params: { id: decodeURIComponent(job[1]!) } };
  const chat = /^\/v1\/botsapp\/bots\/chat\/([^/]+)$/.exec(p);
  if (chat) return { route: "/v1/botsapp/bots/chat/:slug", params: { slug: decodeURIComponent(chat[1]!) } };
  const bot = /^\/v1\/bots\/(?!code\/|first-run\/|approve$)([^/]+)(\/.*)?$/.exec(p);
  if (bot) return { route: `/v1/bots/:slug${bot[2] ?? ""}`, params: { slug: decodeURIComponent(bot[1]!) } };
  return { route: p, params: {} };
}

/** Whether a write tells Talk it changed: one of the topics Talk listens to is among the ones its route publishes. */
export function talkHears(method: string, path: string): boolean {
  const { route, params } = routeOf(path);
  const mine = topicsForScreen("bots.talk");
  return topicsForWrite(method, route, params).some((t) => mine.includes(t));
}

/** In place of a refresh, after a write Talk hears: nothing while a conversation is on (the quiet reload brings it), else the refresh. */
export const TALK_REFRESH: ActionSpec = { kind: "condition", if: voiceOff, then: { kind: "refresh" } };

const isRefresh = (v: unknown): boolean => !!v && typeof v === "object" && !Array.isArray(v) && (v as { kind?: unknown }).kind === "refresh"
  && Object.keys(v).length === 1;
const isWrite = (v: Record<string, unknown>): boolean =>
  v.kind === "callEndpoint" && typeof v.path === "string" && String(v.method ?? "GET").toUpperCase() !== "GET";

/**
 * THE TAPS ON TALK'S THREAD WHILE A CONVERSATION IS ON. An answer's drawing, a change waiting for a yes, a routine to save: each is a
 * write and then a `refresh`, and a refresh gives the screen a new Store, which ends the conversation. Here, once, for every node of
 * the thread: a refresh that follows a write whose route publishes a topic Talk listens to (live/topics.ts) becomes TALK_REFRESH, so
 * while a conversation is on the change comes in by the quiet reload instead. A write Talk does not hear keeps its refresh: the
 * conversation ends there, which is what really happens. With no conversation on, each one runs exactly as it did.
 */
export function quietTaps<T>(tree: T): T {
  const walk = (v: unknown, swap: boolean): unknown => {
    if (Array.isArray(v)) return v.map((x) => walk(x, swap));
    if (!v || typeof v !== "object") return v;
    if (swap && isRefresh(v)) return TALK_REFRESH;
    const o = v as Record<string, unknown>;
    // A write decides for what follows it, by its own route; anything under it that is not a write's answer goes on as it was.
    const write = isWrite(o);
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(o)) {
      out[k] = write && (k === "onSuccess" || k === "onError") ? walk(x, talkHears(String(o.method), String(o.path))) : walk(x, write ? false : swap);
    }
    return out;
  };
  return walk(tree, false) as T;
}

// ===================================================================== what it draws

/**
 * THE VOICE KEY in Talk's box, beside the mic: a bot wearing a headset (glyphs.ts `voiceChat`), white on ink, the size of the box's
 * other keys. It starts the conversation here. `alive`: a phone that plays the motion block, where his eyes blink now and then.
 */
function voiceKey(size: number, alive: boolean): Node {
  const glyph = { size: Math.round(size * 21 / 36), color: C.paper, ground: C.ink };
  return labelled(box([alive ? movingMark("voiceChat", glyph) : mark("voiceChat", glyph)], {
    width: size, height: size, borderRadius: size / 2, backgroundColor: C.ink, alignItems: "center", justifyContent: "center", flexShrink: 0,
  }, "vTap"), "Talk by voice");
}

/** Above the box, before the first conversation: the card that asks for the microphone before the system does. */
function micCard(w: Who): Node {
  return when({ truthy: P("card") }, card([
    text(`Let ${w.name} hear you`, { size: 16, weight: 600, lineHeight: 21 }),
    text(`${w.name} uses the microphone to talk with you out loud, here in the chat. Next, your phone asks you.`, { size: 13, lineHeight: 18, color: C.meta }),
    when({ falsy: P("blocked") }, row([primaryButton("Continue", "vAskMic", { size: "md" })])),
    when({ truthy: P("blocked") }, row([primaryButton("Open Settings", { kind: "openSettings", target: "app" } as ActionSpec, { size: "md" })])),
  ], { gap: 10 }));
}

/** The size of the strip's keys and the box's own (36), and of the bot's face in it. */
const KEY = 36;
const FACE = 30;
const WORDS = { size: 13, lineHeight: 18 };

/**
 * The words, two lines at most, and the NEWEST two when there are more: a box no taller than two lines with its words held to its
 * foot, so what overflows goes off the top. A reply said as it is written keeps its latest words in view, never its first ones.
 */
const lines = (n: Node): Node => box([n], { maxHeight: WORDS.lineHeight * 2, overflow: "hidden", justifyContent: "flex-end", minWidth: 0 });
const bound = (path: string, color: string = C.meta): Node => text("", { ...WORDS, color, bind: path });

/** The state word: a dot (breathing in ink while it is on, still and grey while paused), then the word. */
function stateWord(word: string, on: boolean): Node {
  return row([
    on ? statusMark("working", { color: C.ink, size: 7 }) : box([], { width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.outline }),
    text(word, { size: 13, weight: 600, lineHeight: 18 }),
  ], { gap: 6, alignItems: "center" });
}

/**
 * THE VOICE STRIP, while a conversation is on: just above the box, inside the footer, so it stays over the keyboard and the box does
 * not move when it comes. At its left the face of the one being talked to; then the state in a word and one line of words (what is
 * heard while it listens, what the bot says while it speaks); at its right pause (the mic while paused) and End.
 */
function strip(ctx: BotsCtx, w: Who, rt: boolean): Node {
  const at = (phase: string | string[]): Condition => (Array.isArray(phase) ? { in: [PHASE, phase] } : { eq: [PHASE, phase] });
  const turnsNow: Condition = { eq: [MODE, "turns"] };
  // Listening: in the turns, the words as they are heard (the voice bus); live, the person's last words as the call wrote them.
  const listening = rt
    ? [when({ not: turnsNow }, lines(bound(P("asked")))), when(turnsNow, lines(liveWords({ ...WORDS, color: C.ink })))]
    : [lines(liveWords({ ...WORDS, color: C.ink }))];
  const middle = col([
    when(at("connecting"), stateWord("Connecting", true)),
    when(at("listening"), stateWord("Listening", true)),
    when(at("thinking"), stateWord("Thinking", true)),
    when(at("speaking"), stateWord("Speaking", true)),
    when(at(PAUSED), stateWord("Paused", false)),
    when(at("listening"), col(listening)),
    when(at("thinking"), lines(bound(P("asked")))),
    when(at("speaking"), lines(bound(P("said"), C.ink))),
    when(at(PAUSED), lines(text("Tap to talk", { ...WORDS, color: C.meta }))),
  ], { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 0, justifyContent: "center" });
  const disc = (inner: Node, onPress: ActionRef, label: string, light = false): Node => labelled(box([inner], {
    width: KEY, height: KEY, borderRadius: KEY / 2, alignItems: "center", justifyContent: "center", flexShrink: 0,
    backgroundColor: light ? C.paper : C.ink, ...(light ? { borderWidth: 1, borderColor: C.line } : {}),
  }, onPress), label);
  const bar = box([], { width: 3.5, height: 13, borderRadius: 1.5, backgroundColor: C.paper });
  return when(voiceOn, row([
    avatarOf(ctx, w.slug, FACE),
    // While paused, the words themselves are a way back in: "Tap to talk" means the line, too.
    when(at(PAUSED), labelled(box([middle], { flexGrow: 1, flexShrink: 1, minWidth: 0 }, "vPress"), "Paused. Tap to talk")),
    when({ not: at(PAUSED) }, box([middle], { flexGrow: 1, flexShrink: 1, minWidth: 0 })),
    when(at(ACTIVE), disc(row([bar, bar], { gap: 4 }), "vPress", "Pause")),
    when(at(PAUSED), disc(icon("mic", { size: 17, color: C.paper }), "vPress", "Tap to talk")),
    disc(icon("close", { size: 15, color: C.ink }), "vEnd", `End the conversation with ${w.name}`, true),
  ], {
    gap: 10, paddingVertical: 7, paddingLeft: 8, paddingRight: 7, borderRadius: 26, backgroundColor: C.surface, alignItems: "center",
  }));
}
