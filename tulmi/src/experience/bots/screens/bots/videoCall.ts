/**
 * A VIDEO CALL WITH XOBE (docs/talk-door.md "Video call"): like calling a friend who knows a lot. Xobe is there in a room, another
 * living creature in another one each call; the person talks; Xobe answers out loud, and can put steps on the screen while it talks
 * them through something.
 *
 * WHAT THE APP IN PEOPLE'S HANDS CAN DO, AND NO MORE. The call is the live voice conversation Talk already holds (talkVoice.ts: VoiceRealtime,
 * the phone talking straight to the voice service), started at its own address so the server gives it the video call's two tools
 * (botsBots/talkLive.ts: look, show). The camera is the phone's own: "Show" opens it, the picture is sent (uploadFile, pick "camera") and
 * goes into the call as the person's message. When Xobe wants to see something it asks, and the Show button lights up with what it asked.
 * Pictures taken by themselves every few seconds need an app that can (a Camera that sends what it takes): not this one.
 *
 * THE SCREEN UPDATES UNDER THE CALL. A guide shown, or a wish to see, is the server's: it tells Talk's topic, this screen reloads quietly
 * (its Store is kept, so the call goes on: talkVoice.ts), and draws what the view now says. Everything the call writes is under `c`.
 */
import { tzOr } from "../../../../clock/clock.js";
import type { ActionRef, ActionSpec, Condition, Node } from "../../../../../../shared/types/sdui.js";
import { CAMERA_EVERY_CAPABILITY, SEND_FILE_CAPABILITY } from "../../../../../../shared/types/sdui.js";
import {
  type BotsCtx, C, back, box, canRealtimeCall, col, icon, labelled, page, primaryButton, row, seq, text,
  voiceCall, voiceCallSet, voiceStop, when, meta, emptyState, grow, hasBlock, open, SCREENS,
} from "../../kit.js";
import { CALL_LOOPS, pickCall, type CallLoop, type CallPicture } from "../../callXobe.js";
import { setState, toast } from "./parts.js";
import { sayWhyItFell } from "./talkVoice.js";
import { botTopic } from "../../../../live/topics.js";
import type { TalkView } from "../../../../botsBots/talkLive.js";
import type { Mood } from "../../../../talk/speak.js";
import type { BotsDeps } from "../../live.js";
import { cond, localRemove, localSet, v as value, vocab2 } from "../../../sdui2/build.js";

/** Where the call keeps its state, and the paths the phone writes. */
const P = (k: string): string => `c.${k}`;
const PHASE = P("phase");
const LIVE_VIEW = "/v1/botsapp/talk/live";
const VIDEO = "/v1/botsapp/talk/video";
/** A call is on (or getting there): End shows, Start does not. */
const ON: Condition = { in: [PHASE, ["connecting", "listening", "thinking", "speaking"]] };

export interface VideoCallData {
  view: TalkView; on: boolean;
  /** The look of the person's own Wall bot, if they made one: now and then it is the one on the call (callXobe.ts). */
  own?: unknown;
}

export async function loadVideoCall(deps: Pick<BotsDeps, "api">, on: boolean): Promise<VideoCallData> {
  if (!on) return { view: { state: "none" }, on };
  const [view, mine] = await Promise.all([
    deps.api<TalkView>("GET", LIVE_VIEW).catch((): TalkView => ({ state: "none" })),
    deps.api<{ bot: { look?: unknown } | null }>("GET", "/v1/botsapp/wall/me").catch(() => null), // the Wall is off, or cannot be read: Xobe
  ]);
  return { view, on, ...(mine?.bot?.look ? { own: mine.bot.look } : {}) };
}

/**
 * ONE BOT FOR THE WHOLE CALL. Every reload of this screen draws a new pair from the hat (`c.pic`, `c.next`), and a quiet one, which comes
 * whenever the call's view changes, writes the server's new values over any the phone has not changed itself: the bot and the room changed
 * every few moments of a call. So Start copies who is on the page to `c.held`, which the server never sends, and the call shows that one
 * until the page is left; `c.then` is who a second call on it has. Copied key by key: the reload writes into the pair it follows, so a
 * copy that was the same object would change with it.
 */
const hold = (to: "held" | "then", from: "pic" | "next" | "then"): ActionSpec =>
  setState(P(to), Object.fromEntries((["who", "back", "rest", ...CALL_LOOPS] as const).map((k) => [k, `$state.${P(from)}.${k}`])));

function actions(ctx: BotsCtx): Record<string, ActionSpec> {
  const path = `${VIDEO}/${tzOr(ctx.tzOffsetMinutes)}`;
  const stopIt: ActionSpec = { kind: "callEndpoint", method: "POST", path: `${path}/stop`, body: {}, stay: true } as ActionSpec;
  const ended = setState(PHASE, "ended");
  return {
    cStart: { kind: "checkPermission", permission: "microphone", onGranted: "cGo", onDenied: "cAskMic" } as ActionSpec,
    cAskMic: {
      kind: "requestPermission", permission: "microphone", onGranted: "cGo",
      onDenied: toast("X0 can't hear you yet. Allow the microphone to talk."),
      onBlocked: setState(P("blocked"), true),
    } as ActionSpec,
    // Who is on this call is settled here (HELD). A second call on the same page is another bot, in another room.
    cGo: seq({ kind: "condition", if: { eq: [PHASE, "ended"] }, then: hold("held", "then"), else: hold("held", "pic") } as ActionSpec, hold("then", "next"), setState(PHASE, "connecting"), voiceCall({
      path, viewPath: LIVE_VIEW, statePath: P("rt"), phasePath: PHASE, saidPath: P("said"), heardPath: P("heard"), whyPath: P("why"),
      // Why it could not start or hold, in the phone's own plain words (a build that writes it); else the old line.
      onEnded: ended, onIdle: ended, onFallback: seq(ended, sayWhyItFell("c", "The video call couldn't start:")),
      onBlocked: setState(P("blocked"), true),
    })) as ActionSpec,
    cEnd: seq(setState(PHASE, "ended"), voiceCallSet("end"), stopIt, voiceStop(), { kind: "stopMedia" }) as ActionSpec,
    // The phone's own camera: the picture goes up, small, into the call.
    cShow: {
      kind: "uploadFile", pick: "camera", path: `${VIDEO}/frame`, assignTo: P("shot"), progressTo: P("up"),
      onError: toast("Couldn't send that picture. Try again."),
    } as ActionSpec,
    // With the camera on the page already, Show takes the picture there and then. Opening the phone's own camera over the call puts the
    // app behind it on Android, and a call whose app goes behind something is parked: Show hung up on the person.
    cSnap: { kind: "condition", if: { eq: [P("perm"), "granted"] }, then: seq(setState(P("snap"), true), toast("Showing X0")), else: "cShow" } as ActionSpec,
  };
}

/**
 * WHAT XOBE DOES FOR THE MOOD OF WHAT HE IS SAYING (TalkView.mood, the desktop Ask's moods): laughing, sorry with his eyes down,
 * leaning away from a surprise. The others he says as he says anything.
 */
export const MOOD_LOOP: Readonly<Record<Mood, CallLoop>> = {
  talk: "talk", ponder: "talk", shy: "talk", laugh: "laugh", done: "laugh", sorry: "sorry", nope: "sorry", surprised: "surprised",
};

/**
 * WHERE HE IS, AND HOW MUCH OF THE SCREEN (shares of its height). The room is the whole screen, and he stands at its foot like somebody
 * across a table: his face about a third of the way down, clear of the head's row and over the captions, with air all round him.
 * CALL_TALL is what the pictures are made for (scripts/call3d.ts `size`): changed much, make them again. A Wall bot is photographed whole
 * (wall/portrait.ts, on its own feet), so it stands over the keys, its face where Xobe's is.
 */
export const CALL_TALL = 0.65;
const OWN_TALL = 0.52, OWN_FOOT = 0.12;
/** How long the loops of a call are kept open to be read, once: by then each is on the phone, and a loop nobody sees is a loop unpacked for nothing. */
const AHEAD_MS = 20_000;

/**
 * XOBE ON THE SCREEN: a room, and in front of it a living creature on nothing, the loop of what he is doing now (callXobe.ts): another bot and
 * another room each call. Before a call it is the pair the server drew (c.pic); from Start on, the one the phone holds (c.held, `hold`).
 *
 * ONE PICTURE WHOSE ADDRESS CHANGES, where the build can work an address out (`expr`): the phone keeps showing the loop it has until the next
 * one is read, so nothing is ever blank. Nothing may lie under him instead: he is on nothing, and it would show round him. Any other
 * build draws the loop that is wanted; those of a call are read ahead, so they are there.
 *
 * `own`: the person has a Wall bot, which may be the one on the call, and is placed its own way.
 */
function xobe(mood: Mood | undefined, bound: boolean, own: boolean): Node[] {
  const fill = { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, width: "100%", height: "100%", borderRadius: 0 };
  const stands = (tall: number, foot: number) => ({ position: "absolute", left: 0, right: 0, bottom: `${foot * 100}%`, height: `${tall * 100}%`, borderRadius: 0 });
  type What = CallPicture | "back";
  const image = (source: unknown, style: Record<string, unknown> = fill): Node => ({ type: "Image", props: { contentFit: style === fill ? "cover" : "contain", radius: 0 }, bind: { source }, style }) as unknown as Node;
  const who = `(state.${P("held")} ?? state.${P("pic")})`;
  /** One picture of whoever is on: an address worked out, or, on a build that cannot, the held one's and the drawn one's by turns. */
  const one = (what: What, on?: Condition, style?: Record<string, unknown>): Node[] => (bound
    ? [image(value(`${who}.${what}`), style)]
    : (["held", "pic"] as const).map((k) => when({ all: [k === "held" ? { truthy: P("held") } : { falsy: P("held") }, ...(on ? [on] : [])] }, image(P(`${k}.${what}`), style))));
  const says = MOOD_LOOP[mood ?? "talk"];
  const phase = `state.${PHASE}`;
  const ahead: Node = {
    ...when({ falsy: P("read") }, box(
      (["listen", "think", "talk"] as const).flatMap((w) => one(w, undefined, { width: 2, height: 2, borderRadius: 0 })),
      { position: "absolute", left: 0, bottom: 0, opacity: 0.01 },
    )),
    on: { onAppear: seq({ kind: "delay", ms: AHEAD_MS } as ActionSpec, setState(P("read"), true)) },
  } as Node;
  /** What he is doing now, where whoever it is stands. */
  const now = (style: Record<string, unknown>): Node[] => (bound
    ? [image(value(`${who}[${phase} == "listening" ? "listen" : ${phase} == "thinking" ? "think" : ${phase} == "speaking" ? "${says}" : ${phase} == "ended" ? "rest" : "hello"]`), style)]
    : [
      ...one("hello", { in: [PHASE, ["off", "connecting"]] }, style), ...one("listen", { eq: [PHASE, "listening"] }, style),
      ...one("think", { eq: [PHASE, "thinking"] }, style), ...one(says, { eq: [PHASE, "speaking"] }, style), ...one("rest", { eq: [PHASE, "ended"] }, style),
    ]);
  const xo = now(stands(CALL_TALL, 0));
  if (!own) return [...one("back"), ahead, ...xo];
  const its: Condition = { any: [{ eq: [P("held.who"), "own"] }, { all: [{ falsy: P("held") }, { eq: [P("pic.who"), "own"] }] }] };
  const holds = (c: Condition, nodes: Node[]): Node => when(c, box(nodes, { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }));
  return [...one("back"), ahead, holds({ not: its }, xo), holds(its, now(stands(OWN_TALL, OWN_FOOT)))];
}

/**
 * THE CAMERA, ON BY ITSELF (a build with CameraEvery and SendFile): a small view of what the phone sees, a picture every few seconds
 * sent to the call (`?auto=1`), where only the latest is kept and Xobe sees it when it looks (botsBots/talkLive.ts wantToSee). The back
 * camera first (where they are), a tap to turn it round. Without the camera allowed: a card to allow it, in its place.
 *
 * TURNING THE CAMERA ROUND STOPS THE PICTURES FIRST. On the iPhone a picture asked for while the camera is changing lens takes the
 * app down: the system raises an exception there that nothing in the app can catch (TestFlight 8.9.3 (91): a turn landed on one of
 * the five-second pictures). So the turn is a sequence, and it is all the server's, which is why every build in people's hands has
 * it with a deploy alone: the pictures stop (`every` goes to 0, which the camera reads as none), a moment later the camera turns,
 * and a moment after that the pictures start again. The app's timer starts afresh when they do, so the first picture after a turn
 * is a whole CAMERA_EVERY_MS away, long after the new lens is in. A second tap while a turn is on does nothing.
 */
function cameraView(): Node {
  const turn: ActionSpec = { kind: "condition", if: { eq: [P("facing"), "front"] }, then: setState(P("facing"), "back"), else: setState(P("facing"), "front") } as ActionSpec;
  const wait = (ms: number): ActionSpec => ({ kind: "delay", ms }) as ActionSpec;
  const flip: ActionSpec = {
    kind: "condition", if: { falsy: P("turning") },
    then: { kind: "sequence", actions: [
      setState(P("turning"), true), setState(P("every"), 0), wait(CAMERA_STOP_MS),
      turn, wait(CAMERA_TURN_MS),
      setState(P("every"), CAMERA_EVERY_MS), setState(P("turning"), false),
    ] },
  } as ActionSpec;
  const cam: Node = {
    type: "Camera",
    props: { mode: "photo", everyMs: CAMERA_EVERY_MS, quality: 0.5, facing: "back", permissionInto: P("perm") },
    // `every`: the pictures' own switch, so a turn can stop them (0) and start them again.
    // `capture`: Show, a picture now; the camera puts it back to false itself.
    bind: { facing: P("facing"), everyMs: P("every"), capture: P("snap") },
    on: { onComplete: {
      kind: "condition", if: { truthy: P("snap") },
      then: { kind: "sendFile", uri: "$event.uri", path: `${VIDEO}/frame` }, else: { kind: "sendFile", uri: "$event.uri", path: `${VIDEO}/frame?auto=1` },
    } as ActionSpec },
    style: { width: 104, height: 139, borderRadius: 20, overflow: "hidden", backgroundColor: C.surface },
    children: [col([
      meta("Let X0 see", { size: 12, style: { textAlign: "center" } }),
      labelled(text("Allow camera", { size: 13, weight: 600, lineHeight: 17 }), "Allow the camera"),
    ], { gap: 6, padding: 10, alignItems: "center", justifyContent: "center", flexGrow: 1 }, {
      kind: "requestPermission", permission: "camera", onGranted: setState(P("camOk"), true), onDenied: toast("X0 can't see without the camera."),
    } as ActionSpec)],
  } as Node;
  return box([cam, labelled(box([icon("swap", { size: 16 })], { position: "absolute", right: 6, bottom: 6, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(255,255,255,0.78)", alignItems: "center", justifyContent: "center" }, flip), "Turn the camera round")], { position: "relative", width: 104, height: 139 });
}
/** How often the camera takes a picture by itself during the call. */
export const CAMERA_EVERY_MS = 5000;
/** A turn of the camera: after the pictures stop, before the turn (the app draws the stop, and a picture just asked for is on its way). */
export const CAMERA_STOP_MS = 150;
/** And after the turn, before the pictures start again. Their first is then CAMERA_EVERY_MS later. */
export const CAMERA_TURN_MS = 700;

/**
 * CAPTIONS: what the person said and what Xobe is saying, written out as the call goes, with a key that puts them away and brings
 * them back. On to begin with. The choice is kept on the phone, so the next call starts as the last one was left, where the build has
 * a place for it (`local`); any other keeps it while the page is open.
 */
const CAPTIONS_OFF = "videoCall.captionsOff";
interface Captions { shown(path: string, n: Node): Node; key(lit: Node, unlit: Node): Node[]; turnOff: ActionSpec; turnOn: ActionSpec }
function captions(kept: boolean): Captions {
  const off = kept ? `local.${CAPTIONS_OFF}` : `state.${P("ccOff")}`;
  return {
    shown: (path, n) => (kept ? { ...n, visibleIf: cond(`state.${path} && !${off}`) } : when({ falsy: P("ccOff") }, box([when({ truthy: path }, n)]))),
    key: (lit, unlit) => (kept ? [{ ...lit, visibleIf: cond(`!${off}`) }, { ...unlit, visibleIf: cond(off) }] : [when({ falsy: P("ccOff") }, lit), when({ truthy: P("ccOff") }, unlit)]),
    turnOff: kept ? localSet(CAPTIONS_OFF, true) : setState(P("ccOff"), true),
    turnOn: kept ? localRemove(CAPTIONS_OFF) : setState(P("ccOff"), false),
  };
}
/** Words that grow as they are said: the newest lines stay in sight, the older ones leave over the top. */
const growing = (path: string, o: { size: number; line: number; lines: number; weight?: 500 | 600; color?: string }): Node =>
  box([text("", { size: o.size, weight: o.weight ?? 500, lineHeight: o.line, color: o.color ?? C.ink, bind: path })], { maxHeight: o.line * o.lines, overflow: "hidden", justifyContent: "flex-end" });

/** The steps Xobe put on the screen, numbered. */
function guide(g: NonNullable<TalkView["guide"]>): Node[] {
  return [
    text(g.title, { size: 16, weight: 600, lineHeight: 21 }),
    ...g.steps.map((s, i) => row([
      text(`${i + 1}`, { size: 13, weight: 600, color: C.meta, lineHeight: 19, style: { width: 18 } }),
      text(s, { size: 14, lineHeight: 19, style: { flexShrink: 1 } }),
    ], { gap: 8, alignItems: "flex-start" })),
  ];
}

const autoCamera = (ctx: BotsCtx): boolean => ctx.can.has(CAMERA_EVERY_CAPABILITY) && ctx.can.has(SEND_FILE_CAPABILITY);

export function videoCallPage(ctx: BotsCtx, data: VideoCallData | undefined): ReturnType<typeof page> {
  // The camera is the `media` block's (vocabulary 2): the screen says it needs it, and only a phone that has every block the screen
  // then needs gets it. Any other gets the call as before, with Show.
  // The same for the captions' choice, kept on the phone (`local`).
  const local = hasBlock(ctx, "local") && hasBlock(ctx, "expr");
  const tries: Array<[boolean, boolean]> = [...(autoCamera(ctx) ? [[true, local], [true, false]] as Array<[boolean, boolean]> : []), ...(local ? [[false, true]] as Array<[boolean, boolean]> : [])];
  for (const [camera, kept] of tries) {
    const s = vocab2(callPage(ctx, data, camera, kept));
    if ((s.needs ?? []).every((b) => hasBlock(ctx, b))) return s;
  }
  return callPage(ctx, data, false, false);
}

function callPage(ctx: BotsCtx, data: VideoCallData | undefined, camera: boolean, kept: boolean): ReturnType<typeof page> {
  const d: VideoCallData = data ?? { view: { state: "none" }, on: false };
  if (!canRealtimeCall(ctx)) {
    return page(ctx, { noWake: true, title: "Video call", back: true, body: [emptyState({ pose: "think", title: "Video calls need a newer app", body: "Update X0 Bot to call X0." })] });
  }
  if (!d.on) {
    return page(ctx, { noWake: true, title: "Video call", back: true, body: [emptyState({ pose: "think", title: "Video calls aren't on for you yet", body: "They're coming soon." })] });
  }
  const v = d.view;
  const wants = v.state === "live" && v.video && v.wants ? v.wants : "";
  const [now, next] = pickCall(ctx.user?.id ?? "", d.own);
  const GLASS = "rgba(255,255,255,0.78)";
  /** A round key on the picture. */
  const key = (name: Parameters<typeof icon>[0], label: string, press: ActionRef, o: { bg?: string; color?: string; size?: number } = {}): Node => {
    const size = o.size ?? 60;
    return labelled(box([icon(name, { size: Math.round(size * 0.4), color: o.color ?? C.ink })], {
      width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: o.bg ?? GLASS,
    }, press), label);
  };
  const glass = (children: Node[], gap = 8): Node => col(children, { gap, padding: 16, borderRadius: 22, backgroundColor: "rgba(255,255,255,0.88)" });
  const cc = captions(kept);
  /** The captions' key: solid while they are on. */
  const ccKey = (on: boolean): Node => labelled(box([text("CC", { size: 18, weight: 600, lineHeight: 23, color: on ? C.paper : C.ink })], {
    width: 60, height: 60, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: on ? C.ink : GLASS,
  }, on ? "cCcOff" : "cCcOn"), on ? "Turn captions off" : "Turn captions on");
  const status = (cond: Condition, words: string): Node => when(cond, text(words, { size: 13, lineHeight: 17, color: C.ink }));
  const p = page(ctx, {
    noWake: true, keepAwake: true, title: "Video call", live: [botTopic("talk")], body: [],
    state: { c: {
      phase: "off", said: "", heard: "", rt: {}, blocked: false, shot: null, up: 0, facing: "back", camOk: false, every: CAMERA_EVERY_MS, turning: false,
      perm: "", snap: false, ccOff: false, read: false, pic: now, next,
    } },
    actions: { ...actions(ctx), cCcOff: cc.turnOff, cCcOn: cc.turnOn },
  });
  const root: Node = {
    type: "Stack",
    style: { flex: 1, flexDirection: "column", position: "relative", overflow: "hidden", backgroundColor: C.paper },
    children: [
      ...xobe(v.state === "live" ? v.mood : undefined, kept, !!d.own),
      {
        type: "SafeArea",
        props: { edges: ["top", "bottom"], barStyle: "dark-content" },
        style: { flex: 1, flexDirection: "column", paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14 },
        children: [
          row([
            key("back", "Back", back(), { size: 44 }),
            col([
              text("X0", { size: 18, weight: 600, lineHeight: 23 }),
              status({ eq: [PHASE, "connecting"] }, "Calling…"),
              status({ eq: [PHASE, "listening"] }, "Listening"),
              status({ eq: [PHASE, "thinking"] }, "Thinking…"),
              status({ eq: [PHASE, "speaking"] }, "Talking"),
              status({ eq: [PHASE, "ended"] }, "Call ended"),
            ], { gap: 1, flexShrink: 1, minHeight: 44, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 6, borderRadius: 22, backgroundColor: GLASS }),
            grow(),
            // The camera on by itself, where the build can; else Show is the camera.
            ...(camera ? [when(ON, cameraView())] : []),
          ], { gap: 12, alignItems: "flex-start" }),
          grow(),
          col([
            ...(wants ? [when(ON, glass([meta("X0 wants to see", { size: 12 }), text(wants, { size: 16, weight: 600, lineHeight: 21 })], 4))] : []),
            ...(v.guide ? [glass(guide(v.guide))] : []),
            // The captions: the person's last words over his, each under its name.
            when(ON, col([
              cc.shown(P("heard"), glass([meta("You", { size: 12 }), growing(P("heard"), { size: 14, line: 19, lines: 2, color: C.meta })], 2)),
              cc.shown(P("said"), glass([meta("X0", { size: 12 }), growing(P("said"), { size: 16, line: 22, lines: 4, weight: 600 })], 2)),
            ], { gap: 8 })),
            when({ truthy: P("blocked") }, glass([
              text("Let X0 hear you", { size: 16, weight: 600, lineHeight: 21 }),
              meta("The call needs the microphone. Allow it in Settings.", { size: 13 }),
              row([primaryButton("Open Settings", { kind: "openSettings", target: "app" } as ActionSpec, { size: "md" })]),
            ])),
            // Over, and kept (botsBots/callKeep.ts): the way to its page on Activities.
            ...(v.kept ? [when({ not: ON }, row([row([text("See what came of it", { size: 15, weight: 600, lineHeight: 20 }), icon("chevron", { size: 14, weight: 2 })], {
              gap: 6, minHeight: 48, paddingHorizontal: 20, borderRadius: 24, alignItems: "center", backgroundColor: "rgba(255,255,255,0.88)",
            }, open(SCREENS.activityOne, { id: `vcall:${v.kept}` }))], { justifyContent: "center" }))] : []),
            when({ not: ON }, row([grow(), primaryButton("Start the call", "cStart"), grow()], { paddingTop: 6 })),
            when(ON, row([
              wants
                ? labelled(row([icon("camera", { size: 22, color: C.paper }), text("Show", { size: 16, weight: 600, color: C.paper, lineHeight: 21 })], {
                  gap: 8, height: 60, paddingHorizontal: 24, borderRadius: 30, alignItems: "center", justifyContent: "center", backgroundColor: C.ink,
                }, camera ? "cSnap" : "cShow"), "Show X0 with the camera")
                : key("camera", "Show X0 with the camera", camera ? "cSnap" : "cShow"),
              ...cc.key(ccKey(true), ccKey(false)),
              key("close", "End the call", "cEnd", { bg: "#D8432E", color: C.paper }),
            ], { gap: 24, justifyContent: "center", alignItems: "center", paddingTop: 6 })),
          ], { gap: 14 }),
        ],
      } as Node,
    ],
  };
  return { ...p, root };
}
